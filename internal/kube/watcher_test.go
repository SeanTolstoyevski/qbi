package kube

import (
	"sync"
	"testing"
	"time"

	corev1 "k8s.io/api/core/v1"
	metav1 "k8s.io/apimachinery/pkg/apis/meta/v1"
	"k8s.io/apimachinery/pkg/watch"
	"k8s.io/client-go/kubernetes/fake"
	k8stesting "k8s.io/client-go/testing"
)

// blockingWatch implements watch.Interface with a nil result channel: the
// stream never delivers an event, so runWatch can only end when its context
// is cancelled — which is exactly what Stop must do. It records that Stop was
// called on it.
type blockingWatch struct {
	stopped chan struct{}
}

func (b *blockingWatch) ResultChan() <-chan watch.Event { return nil }

func (b *blockingWatch) Stop() {
	select {
	case <-b.stopped:
	default:
		close(b.stopped)
	}
}

// Stop must cancel every running watch stream: a watcher left running after a
// disconnect would keep the backend talking to a dead cluster forever.
func TestWatcherStopCancelsStreams(t *testing.T) {
	c := &Client{}
	c.mu.Lock()
	cs := fake.NewSimpleClientset()
	c.clientset = cs
	c.mu.Unlock()

	// Route every watch to a blockingWatch so cancellation is the only thing
	// that can terminate a stream.
	var mu sync.Mutex
	var blocking []*blockingWatch
	cs.PrependWatchReactor("*", func(k8stesting.Action) (bool, watch.Interface, error) {
		b := &blockingWatch{stopped: make(chan struct{})}
		mu.Lock()
		blocking = append(blocking, b)
		mu.Unlock()
		return true, b, nil
	})

	// 2 cluster-scoped (Node, Namespace) + 7 namespace-scoped watches.
	const wantStreams = 9

	w := NewWatcher(c, func(WatchEvent) {})
	w.Start("default")

	deadline := time.Now().Add(5 * time.Second)
	for {
		mu.Lock()
		n := len(blocking)
		mu.Unlock()
		if n >= wantStreams {
			break
		}
		if time.Now().After(deadline) {
			t.Fatalf("only %d of %d watch streams started", n, wantStreams)
		}
		time.Sleep(5 * time.Millisecond)
	}

	w.Stop()

	mu.Lock()
	streams := make([]*blockingWatch, len(blocking))
	copy(streams, blocking)
	mu.Unlock()

	for i, b := range streams {
		select {
		case <-b.stopped:
		case <-time.After(3 * time.Second):
			t.Fatalf("watch stream %d was not stopped", i)
		}
	}
}

// Switching the watcher from client A to client B via StartFor must cancel
// client A's cluster-scoped (Node, Namespace) and namespace-scoped (Pod, ...)
// watches, and tag subsequent events with the new ClusterID.
func TestWatcherSwitchClientCancelsOldClusterWatches(t *testing.T) {
	newFakeClient := func() (*Client, *fake.Clientset) {
		c := &Client{}
		cs := fake.NewSimpleClientset()
		c.mu.Lock()
		c.clientset = cs
		c.mu.Unlock()
		return c, cs
	}

	clientA, csA := newFakeClient()
	clientB, csB := newFakeClient()

	type recordedWatch struct {
		resource string
		w        *blockingWatch
	}
	var muA sync.Mutex
	var watchesA []recordedWatch
	csA.PrependWatchReactor("*", func(action k8stesting.Action) (bool, watch.Interface, error) {
		b := &blockingWatch{stopped: make(chan struct{})}
		muA.Lock()
		watchesA = append(watchesA, recordedWatch{resource: action.GetResource().Resource, w: b})
		muA.Unlock()
		return true, b, nil
	})

	podWatchB := watch.NewFake()
	var muB sync.Mutex
	var watchesB []*blockingWatch
	podWatchStartedB := make(chan struct{}, 1)
	csB.PrependWatchReactor("*", func(action k8stesting.Action) (bool, watch.Interface, error) {
		if action.GetResource().Resource == "pods" {
			select {
			case podWatchStartedB <- struct{}{}:
			default:
			}
			return true, podWatchB, nil
		}
		b := &blockingWatch{stopped: make(chan struct{})}
		muB.Lock()
		watchesB = append(watchesB, b)
		muB.Unlock()
		return true, b, nil
	})

	events := make(chan WatchEvent, 16)
	w := NewWatcher(clientA, func(ev WatchEvent) {
		events <- ev
	})
	defer w.Stop()

	// Start on cluster A and wait for all 10 watches (2 cluster-scoped + 8 namespace-scoped).
	w.StartFor(clientA, "cluster-a", "default")

	const wantAllStreams = 10
	deadline := time.Now().Add(5 * time.Second)
	for {
		muA.Lock()
		n := len(watchesA)
		muA.Unlock()
		if n >= wantAllStreams {
			break
		}
		if time.Now().After(deadline) {
			t.Fatalf("cluster A only started %d of %d watch streams", n, wantAllStreams)
		}
		time.Sleep(5 * time.Millisecond)
	}

	// Switch to cluster B.
	w.StartFor(clientB, "cluster-b", "default")

	// Every watch on cluster A (including nodes, namespaces, and pods) must be cancelled.
	muA.Lock()
	snapshotA := make([]recordedWatch, len(watchesA))
	copy(snapshotA, watchesA)
	muA.Unlock()

	seen := map[string]bool{}
	for _, rw := range snapshotA {
		seen[rw.resource] = true
		select {
		case <-rw.w.stopped:
		case <-time.After(3 * time.Second):
			t.Fatalf("cluster A %q watch was not cancelled on cluster switch", rw.resource)
		}
	}
	for _, req := range []string{"nodes", "namespaces", "pods"} {
		if !seen[req] {
			t.Fatalf("expected cluster A to have watched %q", req)
		}
	}

	// Wait for cluster B's pod watch to attach, then emit a Pod Added event.
	select {
	case <-podWatchStartedB:
	case <-time.After(3 * time.Second):
		t.Fatal("cluster B pod watch did not start")
	}

	podWatchB.Add(&corev1.Pod{ObjectMeta: metav1.ObjectMeta{Name: "web-1", Namespace: "default"}})

	select {
	case ev := <-events:
		if ev.ClusterID != "cluster-b" {
			t.Fatalf("WatchEvent.ClusterID = %q, want %q", ev.ClusterID, "cluster-b")
		}
		if ev.Kind != "Pod" || ev.Name != "web-1" || ev.Type != "ADDED" || ev.Namespace != "default" {
			t.Fatalf("unexpected WatchEvent: %+v", ev)
		}
	case <-time.After(3 * time.Second):
		t.Fatal("timed out waiting for WatchEvent from cluster B")
	}
}
