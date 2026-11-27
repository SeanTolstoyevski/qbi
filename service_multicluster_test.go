package main

import (
	"context"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"qbi/internal/kube"
)

func startFakeKubeAPI(t *testing.T, gitVersion string, namespaceName string) (*httptest.Server, *atomic.Int32) {
	t.Helper()
	var versionHits atomic.Int32
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		switch r.URL.Path {
		case "/version":
			versionHits.Add(1)
			fmt.Fprintf(w, `{"major":"1","minor":"30","gitVersion":%q}`, gitVersion)
		case "/api/v1/namespaces":
			fmt.Fprintf(w, `{"apiVersion":"v1","kind":"NamespaceList","items":[{"metadata":{"name":%q},"status":{"phase":"Active"}}]}`, namespaceName)
		default:
			http.NotFound(w, r)
		}
	}))
	t.Cleanup(srv.Close)
	return srv, &versionHits
}

func writeServiceKubeconfig(t *testing.T, filename, ctxName, serverURL string) string {
	t.Helper()
	p := filepath.Join(t.TempDir(), filename)
	cfg := fmt.Sprintf(`apiVersion: v1
kind: Config
clusters:
- name: %s-cluster
  cluster:
    server: %s
contexts:
- name: %s
  context:
    cluster: %s-cluster
    user: %s-user
users:
- name: %s-user
  user: {}
current-context: %s
`, ctxName, serverURL, ctxName, ctxName, ctxName, ctxName, ctxName)
	if err := os.WriteFile(p, []byte(cfg), 0o600); err != nil {
		t.Fatal(err)
	}
	return p
}

func TestMultiClusterSwitchRoutesResourceCallsAndUpdatesTitle(t *testing.T) {
	setUserConfigDir(t)
	t.Setenv("KUBECONFIG", filepath.Join(t.TempDir(), "nonexistent"))

	srvA, hitsA := startFakeKubeAPI(t, "v1.30.1-a", "ns-cluster-a")
	srvB, hitsB := startFakeKubeAPI(t, "v1.31.0-b", "ns-cluster-b")

	// Both files intentionally share the exact same context name "default".
	fileA := writeServiceKubeconfig(t, "prod.yaml", "default", srvA.URL)
	fileB := writeServiceKubeconfig(t, "staging.yaml", "default", srvB.URL)

	s := newTestService()
	var titles []string
	s.setWindowTitle = func(title string) { titles = append(titles, title) }

	if _, err := s.AddKubeconfigPath(fileA); err != nil {
		t.Fatal(err)
	}
	if _, err := s.AddKubeconfigPath(fileB); err != nil {
		t.Fatal(err)
	}

	clusters, err := s.ListClusters()
	if err != nil {
		t.Fatal(err)
	}
	if len(clusters) != 2 {
		t.Fatalf("expected 2 distinct clusters, got %d: %+v", len(clusters), clusters)
	}

	idA := kube.MakeClusterID(fileA, "default")
	idB := kube.MakeClusterID(fileB, "default")

	// Customise Cluster A with an alias and production environment tag.
	updated, err := s.UpdateClusterPrefs(idA, ClusterPrefs{
		Alias:       "Prod EU",
		Environment: "production",
		Pinned:      true,
	})
	if err != nil {
		t.Fatal(err)
	}
	if updated.DisplayName != "Prod EU" || updated.Environment != "production" || !updated.Pinned {
		t.Fatalf("unexpected updated prefs: %+v", updated)
	}

	// Connect to Cluster A and verify ListNamespaces hits Server A.
	infoA, err := s.ConnectCluster(idA)
	if err != nil {
		t.Fatal(err)
	}
	if infoA.DisplayName != "Prod EU" || infoA.ServerVersion != "v1.30.1-a" {
		t.Fatalf("unexpected infoA: %+v", infoA)
	}
	if got := titles[len(titles)-1]; got != "QBI — Prod EU [PRODUCTION]" {
		t.Fatalf("window title = %q, want %q", got, "QBI — Prod EU [PRODUCTION]")
	}
	nsA, err := s.ListNamespaces()
	if err != nil {
		t.Fatal(err)
	}
	if len(nsA) != 1 || nsA[0].Name != "ns-cluster-a" {
		t.Fatalf("expected Cluster A namespaces, got %+v", nsA)
	}

	// Switch to Cluster B and verify ListNamespaces hits Server B.
	infoB, err := s.ConnectCluster(idB)
	if err != nil {
		t.Fatal(err)
	}
	if infoB.ServerVersion != "v1.31.0-b" {
		t.Fatalf("unexpected infoB: %+v", infoB)
	}
	nsB, err := s.ListNamespaces()
	if err != nil {
		t.Fatal(err)
	}
	if len(nsB) != 1 || nsB[0].Name != "ns-cluster-b" {
		t.Fatalf("expected Cluster B namespaces, got %+v", nsB)
	}

	// Switching back to Cluster A must reuse the pooled client without re-probing /version.
	if _, err := s.ConnectCluster(idA); err != nil {
		t.Fatal(err)
	}
	if hitsA.Load() != 1 {
		t.Fatalf("expected pooled switch to A without re-probe, got %d /version hits", hitsA.Load())
	}
	if hitsB.Load() != 1 {
		t.Fatalf("expected 1 /version hit on B, got %d", hitsB.Load())
	}

	// Explicit ReconnectCluster must re-probe /version.
	if _, err := s.ReconnectCluster(idA); err != nil {
		t.Fatal(err)
	}
	if hitsA.Load() != 2 {
		t.Fatalf("expected ReconnectCluster to re-probe /version, got %d hits", hitsA.Load())
	}

	// Disconnect resets window title and prevents resource calls.
	if err := s.DisconnectCluster(idA); err != nil {
		t.Fatal(err)
	}
	if got := titles[len(titles)-1]; got != defaultWindowTitle {
		t.Fatalf("title after disconnect = %q, want %q", got, defaultWindowTitle)
	}
	if _, err := s.ListNamespaces(); err == nil {
		t.Fatal("expected error listing namespaces after disconnect")
	}
}

func TestConfirmDialogIncludesActiveClusterAndEnvironment(t *testing.T) {
	setUserConfigDir(t)
	t.Setenv("KUBECONFIG", filepath.Join(t.TempDir(), "nonexistent"))

	srv, _ := startFakeKubeAPI(t, "v1.30.0", "default")
	file := writeServiceKubeconfig(t, "prod.yaml", "prod-ctx", srv.URL)

	s := newTestService()
	if _, err := s.AddKubeconfigPath(file); err != nil {
		t.Fatal(err)
	}
	id := kube.MakeClusterID(file, "prod-ctx")
	if _, err := s.UpdateClusterPrefs(id, ClusterPrefs{Alias: "EU Prod", Environment: "production"}); err != nil {
		t.Fatal(err)
	}
	if _, err := s.ConnectCluster(id); err != nil {
		t.Fatal(err)
	}

	var capturedMsg string
	s.confirmDialog = func(_, message string) (bool, error) {
		capturedMsg = message
		return false, nil // cancel before cluster write
	}

	ok, err := s.DeleteNamespace("payments")
	if err != nil {
		t.Fatal(err)
	}
	if ok {
		t.Fatal("expected cancelled deletion")
	}
	if !strings.Contains(capturedMsg, "Cluster: EU Prod [PRODUCTION]") {
		t.Fatalf("confirmation dialog missing cluster header: %q", capturedMsg)
	}
	if !strings.Contains(capturedMsg, `namespace "payments"`) {
		t.Fatalf("confirmation dialog missing namespace name: %q", capturedMsg)
	}
}

func TestMultiClusterPortForwardsSurviveSwitchAndStopOnDisconnect(t *testing.T) {
	setUserConfigDir(t)
	t.Setenv("KUBECONFIG", filepath.Join(t.TempDir(), "nonexistent"))
	if err := saveSettings(settings{Experimental: true}); err != nil {
		t.Fatal(err)
	}

	srvA, _ := startFakeKubeAPI(t, "v1.30.0", "default")
	srvB, _ := startFakeKubeAPI(t, "v1.30.0", "default")
	fileA := writeServiceKubeconfig(t, "a.yaml", "ctx-a", srvA.URL)
	fileB := writeServiceKubeconfig(t, "b.yaml", "ctx-b", srvB.URL)

	fakeA := newFakePortForward(4100)
	fakeB := newFakePortForward(4200)
	call := 0

	s := newTestService()
	s.startPortForward = func(_ context.Context, _ kube.PortForwardSpec) (portForwardSession, error) {
		call++
		if call == 1 {
			return fakeA, nil
		}
		return fakeB, nil
	}
	log := &eventLog{}
	s.emitPortForwardStatus = log.add

	if _, err := s.AddKubeconfigPath(fileA); err != nil {
		t.Fatal(err)
	}
	if _, err := s.AddKubeconfigPath(fileB); err != nil {
		t.Fatal(err)
	}
	idA := kube.MakeClusterID(fileA, "ctx-a")
	idB := kube.MakeClusterID(fileB, "ctx-b")

	if _, err := s.ConnectCluster(idA); err != nil {
		t.Fatal(err)
	}
	stA, err := s.StartPortForward("default", "web-0", 0, 8080)
	if err != nil {
		t.Fatal(err)
	}
	if stA.ClusterID != idA || stA.ClusterName != "ctx-a" {
		t.Fatalf("port forward missing cluster identity: %+v", stA)
	}
	close(fakeA.readyCh)
	waitFor(t, func() bool { return log.count("active") == 1 })

	// Switch to Cluster B: Cluster A's port forward must remain alive!
	if _, err := s.ConnectCluster(idB); err != nil {
		t.Fatal(err)
	}
	select {
	case <-fakeA.stopped:
		t.Fatal("switching clusters must NOT stop Cluster A's port forward")
	default:
	}

	// Same namespace/pod/remotePort on Cluster B must be allowed (different cluster).
	stB, err := s.StartPortForward("default", "web-0", 0, 8080)
	if err != nil {
		t.Fatalf("same pod on another cluster must be allowed: %v", err)
	}
	if stB.ClusterID != idB || stB.ClusterName != "ctx-b" {
		t.Fatalf("port forward B missing cluster identity: %+v", stB)
	}
	close(fakeB.readyCh)
	waitFor(t, func() bool { return log.count("active") == 2 })

	if got := len(s.ListPortForwards()); got != 2 {
		t.Fatalf("expected 2 forwards across both clusters, got %d", got)
	}

	// Disconnecting Cluster A stops ONLY Cluster A's forward.
	if err := s.DisconnectCluster(idA); err != nil {
		t.Fatal(err)
	}
	waitFor(t, func() bool { return len(s.ListPortForwards()) == 1 })
	select {
	case <-fakeA.stopped:
	case <-time.After(time.Second):
		t.Fatal("Cluster A forward was not stopped on disconnect")
	}
	select {
	case <-fakeB.stopped:
		t.Fatal("Cluster B forward must survive disconnecting Cluster A")
	default:
	}

	// Removing Cluster B's kubeconfig source tears down Cluster B's forward too.
	if err := s.RemoveKubeconfigSource(fileB); err != nil {
		t.Fatal(err)
	}
	waitFor(t, func() bool { return len(s.ListPortForwards()) == 0 })
}

func TestMultiClusterSwitchCancelsPreviousLogStreams(t *testing.T) {
	setUserConfigDir(t)
	t.Setenv("KUBECONFIG", filepath.Join(t.TempDir(), "nonexistent"))

	srvA, _ := startFakeKubeAPI(t, "v1.30.0", "default")
	srvB, _ := startFakeKubeAPI(t, "v1.30.0", "default")
	fileA := writeServiceKubeconfig(t, "a.yaml", "ctx-a", srvA.URL)
	fileB := writeServiceKubeconfig(t, "b.yaml", "ctx-b", srvB.URL)

	s := newTestService()
	_, _ = s.AddKubeconfigPath(fileA)
	_, _ = s.AddKubeconfigPath(fileB)
	idA := kube.MakeClusterID(fileA, "ctx-a")
	idB := kube.MakeClusterID(fileB, "ctx-b")

	if _, err := s.ConnectCluster(idA); err != nil {
		t.Fatal(err)
	}
	key, err := s.StartLogStream("default", "pod-a", "app", LogStreamOptions{})
	if err != nil {
		t.Fatal(err)
	}

	// Switching to Cluster B cancels and cleans up Cluster A's stream.
	if _, err := s.ConnectCluster(idB); err != nil {
		t.Fatal(err)
	}
	s.mu.Lock()
	_, stillExists := s.streams[key]
	s.mu.Unlock()
	if stillExists {
		t.Fatal("switching clusters must cancel and clean up previous cluster's log stream")
	}
}

func TestMultiClusterSettingsPersistenceAndMigration(t *testing.T) {
	setUserConfigDir(t)
	// Legacy settings.json had only kubeconfigPath.
	legacyFile := filepath.Join(t.TempDir(), "legacy.yaml")
	if err := saveSettings(settings{KubeconfigPath: legacyFile}); err != nil {
		t.Fatal(err)
	}

	app := NewApp()
	app.startup(context.Background())

	got := app.kubeManager().ExplicitSources()
	if len(got) != 1 || got[0] != legacyFile {
		t.Fatalf("legacy KubeconfigPath was not migrated on startup: %v", got)
	}
}
