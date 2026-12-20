package kube

import (
	"context"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	corev1 "k8s.io/api/core/v1"
	metav1 "k8s.io/apimachinery/pkg/apis/meta/v1"
)

// versionServer serves just enough of the API server for the reachability
// probe: an unauthenticated /version endpoint.
func versionServer() *httptest.Server {
	return httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/version" {
			w.Header().Set("Content-Type", "application/json")
			fmt.Fprint(w, `{"major":"1","minor":"30","gitVersion":"v1.30.0-test"}`)
			return
		}
		http.NotFound(w, r)
	}))
}

// writeTestKubeconfig writes a minimal kubeconfig pointing at server so that
// Connect has a real endpoint to reach.
func writeTestKubeconfig(t *testing.T, server string) string {
	t.Helper()
	path := filepath.Join(t.TempDir(), "config")
	cfg := fmt.Sprintf(`apiVersion: v1
kind: Config
clusters:
- name: test
  cluster:
    server: %s
contexts:
- name: test
  context:
    cluster: test
    user: test
users:
- name: test
  user: {}
current-context: test
`, server)
	if err := os.WriteFile(path, []byte(cfg), 0o600); err != nil {
		t.Fatal(err)
	}
	return path
}

// Connect is the frontend's green light for every cluster action, so it must
// only succeed against a reachable API server.
func TestConnectVerifiesReachability(t *testing.T) {
	srv := versionServer()
	defer srv.Close()

	c := NewClient()
	c.SetKubeconfigPath(writeTestKubeconfig(t, srv.URL))
	info, err := c.Connect("")
	if err != nil {
		t.Fatalf("Connect against a reachable server failed: %v", err)
	}
	if info.Name != "test" {
		t.Fatalf("Connect returned context %q, want %q", info.Name, "test")
	}
	if _, err := c.clientOrErr(); err != nil {
		t.Fatalf("Connect did not install a clientset: %v", err)
	}

	srv.Close()
	_, err = c.Connect("")
	if err == nil {
		t.Fatal("Connect against an unreachable server succeeded, want error")
	}
	if !strings.Contains(err.Error(), "reachability") {
		t.Fatalf("Connect error %q does not identify the reachability probe", err)
	}
}

// A failed reconnect must not clobber the previous clientset: the backend
// should stay on the last working connection instead of dropping to a client
// that was never verified.
func TestConnectFailureKeepsPreviousClient(t *testing.T) {
	srv := versionServer()
	defer srv.Close()

	c := NewClient()
	c.SetKubeconfigPath(writeTestKubeconfig(t, srv.URL))
	if _, err := c.Connect(""); err != nil {
		t.Fatalf("initial Connect failed: %v", err)
	}

	srv.Close()
	if _, err := c.Connect(""); err == nil {
		t.Fatal("Connect against the dead server succeeded, want error")
	}
	if _, err := c.clientOrErr(); err != nil {
		t.Fatalf("failed Connect dropped the previous clientset: %v", err)
	}
	if got := c.CurrentContext(); got != "test" {
		t.Fatalf("failed Connect changed the current context to %q", got)
	}
}

func TestAgeFormattingAndClamping(t *testing.T) {
	now := time.Date(2026, 6, 15, 12, 0, 0, 500_000_000, time.UTC)
	if got := ageAt(metav1.Time{}, now); got != "" {
		t.Errorf("ageAt(zero) = %q, want empty", got)
	}
	if got := ageAt(metav1.NewTime(now.Add(2*time.Minute)), now); got != "0s" {
		t.Errorf("ageAt(future) = %q, want 0s", got)
	}
	cases := []struct {
		name string
		ts   time.Time
		want string
	}{
		{"sub-second truncated matches formatTimestamp", time.Date(2026, 6, 15, 11, 59, 59, 900_000_000, time.UTC), "1s"},
		{"exact 0s", now, "0s"},
		{"59s upper bound", time.Date(2026, 6, 15, 11, 59, 1, 0, time.UTC), "59s"},
		{"1m lower bound", time.Date(2026, 6, 15, 11, 59, 0, 0, time.UTC), "1m"},
		{"59m upper bound", time.Date(2026, 6, 15, 11, 1, 0, 0, time.UTC), "59m"},
		{"1h lower bound", time.Date(2026, 6, 15, 11, 0, 0, 0, time.UTC), "1h"},
		{"23h upper bound", time.Date(2026, 6, 14, 13, 0, 0, 0, time.UTC), "23h"},
		{"1d lower bound", time.Date(2026, 6, 14, 12, 0, 0, 0, time.UTC), "1d"},
		{"multi-day", time.Date(2026, 6, 12, 0, 0, 0, 0, time.UTC), "3d"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			if got := ageAt(metav1.NewTime(tc.ts), now); got != tc.want {
				t.Errorf("ageAt(%v, %v) = %q, want %q", tc.ts, now, got, tc.want)
			}
		})
	}
	if got := age(metav1.NewTime(time.Now().Add(2 * time.Minute))); got != "0s" {
		t.Errorf("age(future) = %q, want 0s", got)
	}
}

func TestFormatTimestamp(t *testing.T) {
	if got := formatTimestamp(metav1.Time{}); got != "" {
		t.Errorf("formatTimestamp(zero) = %q, want empty", got)
	}
	utc := time.Date(2026, 6, 15, 12, 34, 56, 0, time.UTC)
	if got := formatTimestamp(metav1.NewTime(utc)); got != "2026-06-15T12:34:56Z" {
		t.Errorf("formatTimestamp(utc) = %q, want 2026-06-15T12:34:56Z", got)
	}
	plus3 := time.FixedZone("UTC+3", 3*3600)
	local := time.Date(2026, 6, 15, 15, 34, 56, 0, plus3)
	if got := formatTimestamp(metav1.NewTime(local)); got != "2026-06-15T12:34:56Z" {
		t.Errorf("formatTimestamp(UTC+3) = %q, want 2026-06-15T12:34:56Z", got)
	}
}

func TestSummarisePodCreatedAt(t *testing.T) {
	created := time.Now().Add(-3*time.Hour - 30*time.Minute).UTC().Truncate(time.Second)
	pod := &corev1.Pod{
		ObjectMeta: metav1.ObjectMeta{
			Name:              "web-1",
			Namespace:         "default",
			CreationTimestamp: metav1.NewTime(created),
		},
	}
	info := summarisePod(pod)
	wantTS := created.Format(time.RFC3339)
	if info.CreatedAt != wantTS {
		t.Errorf("summarisePod CreatedAt = %q, want %q", info.CreatedAt, wantTS)
	}

	zeroPod := &corev1.Pod{
		ObjectMeta: metav1.ObjectMeta{Name: "zero", Namespace: "default"},
	}
	zeroInfo := summarisePod(zeroPod)
	if zeroInfo.CreatedAt != "" {
		t.Errorf("zero pod got CreatedAt=%q, want empty", zeroInfo.CreatedAt)
	}
}

func TestClientPodPopulatesCreatedAt(t *testing.T) {
	created := time.Now().Add(-5*time.Minute - 30*time.Second).UTC().Truncate(time.Second)
	pod := &corev1.Pod{
		ObjectMeta: metav1.ObjectMeta{
			Name:              "api-1",
			Namespace:         "default",
			CreationTimestamp: metav1.NewTime(created),
		},
	}
	c := newTestClient(pod)
	detail, err := c.Pod(context.Background(), "default", "api-1")
	if err != nil {
		t.Fatalf("Pod() error: %v", err)
	}
	wantTS := created.Format(time.RFC3339)
	if detail.CreatedAt != wantTS {
		t.Errorf("Pod().CreatedAt = %q, want %q", detail.CreatedAt, wantTS)
	}
}
