package kube

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"
)

func countingVersionServer(t *testing.T, gitVersion string) (*httptest.Server, *atomic.Int32) {
	t.Helper()
	var hits atomic.Int32
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/version" {
			hits.Add(1)
			w.Header().Set("Content-Type", "application/json")
			fmt.Fprintf(w, `{"major":"1","minor":"30","gitVersion":%q}`, gitVersion)
			return
		}
		http.NotFound(w, r)
	}))
	t.Cleanup(srv.Close)
	return srv, &hits
}

func writeNamedKubeconfig(t *testing.T, dir, filename, contextName, namespace, server string) string {
	t.Helper()
	path := filepath.Join(dir, filename)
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
    namespace: %s
users:
- name: %s-user
  user: {}
current-context: %s
`, contextName, server, contextName, contextName, contextName, namespace, contextName, contextName)
	if err := os.WriteFile(path, []byte(cfg), 0o600); err != nil {
		t.Fatal(err)
	}
	return path
}

// isolateDefaultKubeconfig points KUBECONFIG at a nonexistent path so the host
// machine's ~/.kube/config never leaks into manager tests.
func isolateDefaultKubeconfig(t *testing.T) {
	t.Helper()
	t.Setenv("KUBECONFIG", filepath.Join(t.TempDir(), "nonexistent-kubeconfig"))
}

func TestMakeAndParseClusterID(t *testing.T) {
	cases := []struct {
		name        string
		sourceID    string
		contextName string
		wantID      string
		wantSrc     string
		wantCtx     string
	}{
		{
			name:        "default explicit constant",
			sourceID:    DefaultSourceID,
			contextName: "minikube",
			wantID:      "default::minikube",
			wantSrc:     DefaultSourceID,
			wantCtx:     "minikube",
		},
		{
			name:        "empty source defaults to default",
			sourceID:    "",
			contextName: "kind-dev",
			wantID:      "default::kind-dev",
			wantSrc:     DefaultSourceID,
			wantCtx:     "kind-dev",
		},
		{
			name:        "windows drive path with colon",
			sourceID:    `C:\Users\me\prod.yaml`,
			contextName: "default",
			wantID:      `file::` + filepath.Clean(`C:\Users\me\prod.yaml`) + `::default`,
			wantSrc:     filepath.Clean(`C:\Users\me\prod.yaml`),
			wantCtx:     "default",
		},
		{
			name:        "windows path with EKS ARN context",
			sourceID:    `C:\Users\me\eks.yaml`,
			contextName: "arn:aws:eks:us-east-1:123456789012:cluster/prod",
			wantID:      `file::` + filepath.Clean(`C:\Users\me\eks.yaml`) + `::arn:aws:eks:us-east-1:123456789012:cluster/prod`,
			wantSrc:     filepath.Clean(`C:\Users\me\eks.yaml`),
			wantCtx:     "arn:aws:eks:us-east-1:123456789012:cluster/prod",
		},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			id := MakeClusterID(tc.sourceID, tc.contextName)
			if id != tc.wantID {
				t.Fatalf("MakeClusterID(%q, %q) = %q, want %q", tc.sourceID, tc.contextName, id, tc.wantID)
			}
			src, ctx, ok := ParseClusterID(id)
			if !ok {
				t.Fatalf("ParseClusterID(%q) returned ok=false", id)
			}
			if src != tc.wantSrc || ctx != tc.wantCtx {
				t.Fatalf("ParseClusterID(%q) = (%q, %q), want (%q, %q)", id, src, ctx, tc.wantSrc, tc.wantCtx)
			}
		})
	}

	invalid := []string{
		"",
		"default::",
		"file::",
		"file::::ctx",
		"file::C:\\prod.yaml::",
		"file::no-separator",
		"unknown::foo",
	}
	for _, bad := range invalid {
		if src, ctx, ok := ParseClusterID(bad); ok {
			t.Fatalf("ParseClusterID(%q) = (%q, %q, true), want ok=false", bad, src, ctx)
		}
	}
}

func TestManagerIdenticalContextNamesAcrossFiles(t *testing.T) {
	isolateDefaultKubeconfig(t)

	srvProd, _ := countingVersionServer(t, "v1.30.1-prod")
	srvStage, _ := countingVersionServer(t, "v1.29.4-staging")

	dir := t.TempDir()
	prodPath := writeNamedKubeconfig(t, dir, "prod.yaml", "default", "production", srvProd.URL)
	stagePath := writeNamedKubeconfig(t, dir, "staging.yaml", "default", "staging", srvStage.URL)

	m := NewManager()
	srcProd, err := m.AddSource(prodPath)
	if err != nil {
		t.Fatalf("AddSource(prod) failed: %v", err)
	}
	if !srcProd.Exists || srcProd.ContextCount != 1 || srcProd.Error != "" {
		t.Fatalf("unexpected prod source status: %+v", srcProd)
	}
	if _, err := m.AddSource(stagePath); err != nil {
		t.Fatalf("AddSource(staging) failed: %v", err)
	}

	clusters, err := m.Clusters()
	if err != nil {
		t.Fatalf("Clusters() failed: %v", err)
	}
	if len(clusters) != 2 {
		t.Fatalf("got %d clusters, want 2: %+v", len(clusters), clusters)
	}

	// Sorted deterministically: same Name ("default"), then SourceLabel ("prod.yaml" < "staging.yaml").
	if clusters[0].SourceLabel != "prod.yaml" || clusters[1].SourceLabel != "staging.yaml" {
		t.Fatalf("unexpected cluster ordering/labels: %+v", clusters)
	}
	if clusters[0].ID == clusters[1].ID {
		t.Fatalf("clusters with identical context names collided on ID %q", clusters[0].ID)
	}
	if clusters[0].Server != srvProd.URL || clusters[1].Server != srvStage.URL {
		t.Fatalf("unexpected servers: %q, %q", clusters[0].Server, clusters[1].Server)
	}

	infoProd, err := m.Connect(clusters[0].ID, false)
	if err != nil {
		t.Fatalf("Connect(prod) failed: %v", err)
	}
	if infoProd.ServerVersion != "v1.30.1-prod" || !infoProd.Connected || !infoProd.Active {
		t.Fatalf("unexpected prod connect info: %+v", infoProd)
	}

	infoStage, err := m.Connect(clusters[1].ID, false)
	if err != nil {
		t.Fatalf("Connect(staging) failed: %v", err)
	}
	if infoStage.ServerVersion != "v1.29.4-staging" || !infoStage.Connected || !infoStage.Active {
		t.Fatalf("unexpected staging connect info: %+v", infoStage)
	}
	if m.ActiveClusterID() != clusters[1].ID {
		t.Fatalf("ActiveClusterID = %q, want %q", m.ActiveClusterID(), clusters[1].ID)
	}

	// Verify ClientFor returns distinct clients with distinct server versions.
	cProd, err := m.ClientFor(clusters[0].ID)
	if err != nil || cProd.ServerVersion() != "v1.30.1-prod" {
		t.Fatalf("ClientFor(prod) = (%v, %v), want v1.30.1-prod", cProd, err)
	}
	cStage, err := m.ClientFor(clusters[1].ID)
	if err != nil || cStage.ServerVersion() != "v1.29.4-staging" {
		t.Fatalf("ClientFor(staging) = (%v, %v), want v1.29.4-staging", cStage, err)
	}
}

func TestManagerInstantSwitchAndForceReconnect(t *testing.T) {
	isolateDefaultKubeconfig(t)

	srvA, hitsA := countingVersionServer(t, "v1.30.0-a")
	srvB, hitsB := countingVersionServer(t, "v1.30.0-b")

	dir := t.TempDir()
	pathA := writeNamedKubeconfig(t, dir, "a.yaml", "ctx-a", "default", srvA.URL)
	pathB := writeNamedKubeconfig(t, dir, "b.yaml", "ctx-b", "default", srvB.URL)

	m := NewManager()
	m.SetExplicitSources([]string{pathA, pathB})

	idA := MakeClusterID(pathA, "ctx-a")
	idB := MakeClusterID(pathB, "ctx-b")

	if _, err := m.Connect(idA, false); err != nil {
		t.Fatalf("Connect(A) failed: %v", err)
	}
	if _, err := m.Connect(idB, false); err != nil {
		t.Fatalf("Connect(B) failed: %v", err)
	}
	if hitsA.Load() != 1 || hitsB.Load() != 1 {
		t.Fatalf("initial probe counts = (%d, %d), want (1, 1)", hitsA.Load(), hitsB.Load())
	}

	// Switching back to A with forceReconnect=false must NOT re-probe server A.
	info, err := m.Connect(idA, false)
	if err != nil {
		t.Fatalf("instant switch to A failed: %v", err)
	}
	if !info.Active || !info.Connected || info.ServerVersion != "v1.30.0-a" {
		t.Fatalf("unexpected switch info: %+v", info)
	}
	if hitsA.Load() != 1 {
		t.Fatalf("instant switch re-probed server A (%d hits, want 1)", hitsA.Load())
	}
	if m.ActiveClusterID() != idA {
		t.Fatalf("ActiveClusterID = %q, want %q", m.ActiveClusterID(), idA)
	}

	// forceReconnect=true MUST re-probe server A.
	if _, err := m.Connect(idA, true); err != nil {
		t.Fatalf("forceReconnect(A) failed: %v", err)
	}
	if hitsA.Load() != 2 {
		t.Fatalf("forceReconnect did not re-probe server A (%d hits, want 2)", hitsA.Load())
	}
}

func TestManagerFailedSwitchPreservesActiveAndForceReconnectClearsDeadActive(t *testing.T) {
	isolateDefaultKubeconfig(t)

	srvA, _ := countingVersionServer(t, "v1.30.0-a")
	srvB, _ := countingVersionServer(t, "v1.30.0-b")

	dir := t.TempDir()
	pathA := writeNamedKubeconfig(t, dir, "a.yaml", "ctx-a", "default", srvA.URL)
	pathB := writeNamedKubeconfig(t, dir, "b.yaml", "ctx-b", "default", srvB.URL)

	m := NewManager()
	m.SetExplicitSources([]string{pathA, pathB})

	idA := MakeClusterID(pathA, "ctx-a")
	idB := MakeClusterID(pathB, "ctx-b")

	if _, err := m.Connect(idA, false); err != nil {
		t.Fatalf("Connect(A) failed: %v", err)
	}

	// Shut down server B before trying to switch to B.
	srvB.Close()
	if _, err := m.Connect(idB, false); err == nil {
		t.Fatal("Connect to dead cluster B succeeded, want error")
	}

	// Cluster A must remain active and intact.
	if m.ActiveClusterID() != idA {
		t.Fatalf("failed switch changed active cluster to %q, want %q", m.ActiveClusterID(), idA)
	}
	if c, err := m.ActiveClient(); err != nil || c == nil {
		t.Fatalf("failed switch broke ActiveClient: (%v, %v)", c, err)
	}

	// Now kill server A and run an explicit forceReconnect on the dead active cluster.
	srvA.Close()
	if _, err := m.Connect(idA, true); err == nil {
		t.Fatal("forceReconnect on dead active cluster A succeeded, want error")
	}
	if m.ActiveClusterID() != "" {
		t.Fatalf("failed forceReconnect on dead active cluster kept activeID=%q, want empty", m.ActiveClusterID())
	}
	if _, err := m.ActiveClient(); err == nil {
		t.Fatal("ActiveClient succeeded after dead active cluster was torn down")
	}
	if got := m.ConnectedIDs(); len(got) != 0 {
		t.Fatalf("ConnectedIDs = %v, want empty", got)
	}
}

func TestManagerDisconnectDoesNotAutoSwitch(t *testing.T) {
	isolateDefaultKubeconfig(t)

	srvA, _ := countingVersionServer(t, "v1.30.0-a")
	srvB, _ := countingVersionServer(t, "v1.30.0-b")

	dir := t.TempDir()
	pathA := writeNamedKubeconfig(t, dir, "a.yaml", "ctx-a", "default", srvA.URL)
	pathB := writeNamedKubeconfig(t, dir, "b.yaml", "ctx-b", "default", srvB.URL)

	m := NewManager()
	m.SetExplicitSources([]string{pathA, pathB})
	idA := MakeClusterID(pathA, "ctx-a")
	idB := MakeClusterID(pathB, "ctx-b")

	if _, err := m.Connect(idA, false); err != nil {
		t.Fatalf("Connect(A) failed: %v", err)
	}
	if _, err := m.Connect(idB, false); err != nil {
		t.Fatalf("Connect(B) failed: %v", err)
	}

	// Disconnect active cluster B: should return wasActive=true and NOT auto-jump to A.
	if wasActive := m.Disconnect(idB); !wasActive {
		t.Fatal("Disconnect(active) returned wasActive=false, want true")
	}
	if m.ActiveClusterID() != "" {
		t.Fatalf("ActiveClusterID = %q after disconnecting active, want empty", m.ActiveClusterID())
	}
	// Cluster A remains connected in the pool.
	if ids := m.ConnectedIDs(); len(ids) != 1 || ids[0] != idA {
		t.Fatalf("ConnectedIDs = %v, want [%s]", ids, idA)
	}
	// Disconnecting non-active A returns wasActive=false.
	if wasActive := m.Disconnect(idA); wasActive {
		t.Fatal("Disconnect(non-active) returned wasActive=true, want false")
	}
	if ids := m.ConnectedIDs(); len(ids) != 0 {
		t.Fatalf("ConnectedIDs = %v, want empty", ids)
	}
}

func TestManagerRemoveSource(t *testing.T) {
	isolateDefaultKubeconfig(t)

	srvA, _ := countingVersionServer(t, "v1.30.0-a")
	dir := t.TempDir()
	pathA := writeNamedKubeconfig(t, dir, "a.yaml", "ctx-a", "default", srvA.URL)

	m := NewManager()
	if _, err := m.AddSource(""); err == nil {
		t.Fatal("AddSource(\"\") succeeded, want error")
	}
	if _, err := m.AddSource(pathA); err != nil {
		t.Fatalf("AddSource(pathA) failed: %v", err)
	}
	// Adding duplicate should not create a second entry.
	if _, err := m.AddSource(pathA); err != nil {
		t.Fatalf("duplicate AddSource(pathA) failed: %v", err)
	}
	if got := m.ExplicitSources(); len(got) != 1 {
		t.Fatalf("ExplicitSources = %v, want 1 entry", got)
	}

	// Refuses removing "default".
	if removed, ids := m.RemoveSource(DefaultSourceID); removed || len(ids) != 0 {
		t.Fatalf("RemoveSource(default) = (%v, %v), want (false, nil)", removed, ids)
	}

	idA := MakeClusterID(pathA, "ctx-a")
	if _, err := m.Connect(idA, false); err != nil {
		t.Fatalf("Connect(A) failed: %v", err)
	}

	removed, disconnected := m.RemoveSource(pathA)
	if !removed {
		t.Fatal("RemoveSource(pathA) returned removed=false, want true")
	}
	if len(disconnected) != 1 || disconnected[0] != idA {
		t.Fatalf("RemoveSource disconnected = %v, want [%s]", disconnected, idA)
	}
	if m.ActiveClusterID() != "" {
		t.Fatalf("ActiveClusterID = %q after RemoveSource, want empty", m.ActiveClusterID())
	}
	if got := m.ExplicitSources(); len(got) != 0 {
		t.Fatalf("ExplicitSources = %v, want empty", got)
	}
}

func TestManagerBrokenAndMissingSourcesDegradeGracefully(t *testing.T) {
	isolateDefaultKubeconfig(t)

	srv, _ := countingVersionServer(t, "v1.30.0")
	dir := t.TempDir()
	validPath := writeNamedKubeconfig(t, dir, "good.yaml", "good-ctx", "default", srv.URL)
	brokenPath := filepath.Join(dir, "broken.yaml")
	if err := os.WriteFile(brokenPath, []byte(":::not valid yaml::: ["), 0o600); err != nil {
		t.Fatal(err)
	}
	missingPath := filepath.Join(dir, "missing.yaml")

	m := NewManager()
	m.SetExplicitSources([]string{brokenPath, missingPath, validPath})

	sources := m.Sources()
	var sawBrokenErr, sawMissing, sawValid bool
	for _, s := range sources {
		switch s.ID {
		case filepath.Clean(brokenPath):
			if s.Exists && s.Error != "" {
				sawBrokenErr = true
			}
		case filepath.Clean(missingPath):
			if !s.Exists && s.Error == "" {
				sawMissing = true
			}
		case filepath.Clean(validPath):
			if s.Exists && s.Error == "" && s.ContextCount == 1 {
				sawValid = true
			}
		}
	}
	if !sawBrokenErr || !sawMissing || !sawValid {
		t.Fatalf("unexpected source inspection results: %+v", sources)
	}

	// Valid cluster is still returned despite broken and missing peers.
	clusters, err := m.Clusters()
	if err != nil {
		t.Fatalf("Clusters() failed when valid source exists: %v", err)
	}
	if len(clusters) != 1 || clusters[0].Name != "good-ctx" {
		t.Fatalf("got clusters %+v, want [good-ctx]", clusters)
	}

	// Lookup via ClusterInfoByID works for unconnected valid cluster.
	info, ok := m.ClusterInfoByID(clusters[0].ID)
	if !ok || info.Name != "good-ctx" || info.Connected {
		t.Fatalf("ClusterInfoByID = (%+v, %v), want unconnected good-ctx", info, ok)
	}

	// When ONLY a broken source exists, Clusters() surfaces the parse error.
	mBrokenOnly := NewManager()
	mBrokenOnly.SetExplicitSources([]string{brokenPath})
	if _, err := mBrokenOnly.Clusters(); err == nil {
		t.Fatal("Clusters() with only a broken source succeeded, want error")
	}
}

func TestClientServerVersionAndDisconnect(t *testing.T) {
	srv, _ := countingVersionServer(t, "v1.31.2")
	c := NewClient()
	c.SetKubeconfigPath(writeTestKubeconfig(t, srv.URL))

	if _, err := c.Connect(""); err != nil {
		t.Fatalf("Connect failed: %v", err)
	}
	if got := c.ServerVersion(); got != "v1.31.2" {
		t.Fatalf("ServerVersion = %q, want %q", got, "v1.31.2")
	}

	c.Disconnect()
	if got := c.ServerVersion(); got != "" {
		t.Fatalf("ServerVersion after Disconnect = %q, want empty", got)
	}
	if got := c.CurrentContext(); got != "" {
		t.Fatalf("CurrentContext after Disconnect = %q, want empty", got)
	}
	if _, err := c.clientOrErr(); err == nil || !strings.Contains(err.Error(), "not connected") {
		t.Fatalf("clientOrErr after Disconnect = %v, want not connected error", err)
	}
}
