package kube

import (
	"fmt"
	"os"
	"path/filepath"
	"runtime"
	"sort"
	"strings"
	"sync"

	"k8s.io/client-go/tools/clientcmd"
	clientcmdapi "k8s.io/client-go/tools/clientcmd/api"
)

// DefaultSourceID identifies the default kubeconfig lookup (KUBECONFIG env var
// or ~/.kube/config) as opposed to an explicitly added kubeconfig file.
const DefaultSourceID = "default"

// MakeClusterID builds the canonical identifier for a context within a
// kubeconfig source. Default-source contexts use "default::<ctx>" and explicit
// files use "file::<cleanPath>::<ctx>".
func MakeClusterID(sourceID, contextName string) string {
	sourceID = strings.TrimSpace(sourceID)
	if sourceID == "" || sourceID == DefaultSourceID {
		return "default::" + contextName
	}
	return "file::" + filepath.Clean(sourceID) + "::" + contextName
}

// ParseClusterID splits a canonical cluster ID back into its sourceID and
// contextName. Explicit file paths may contain colons (e.g. Windows drive
// letters like C:\foo\bar.yaml), so file IDs are split at the last "::".
func ParseClusterID(clusterID string) (sourceID, contextName string, ok bool) {
	if strings.HasPrefix(clusterID, "default::") {
		ctx := strings.TrimPrefix(clusterID, "default::")
		if ctx == "" {
			return "", "", false
		}
		return DefaultSourceID, ctx, true
	}
	if strings.HasPrefix(clusterID, "file::") {
		rest := strings.TrimPrefix(clusterID, "file::")
		sep := strings.LastIndex(rest, "::")
		if sep <= 0 {
			return "", "", false
		}
		path := strings.TrimSpace(rest[:sep])
		ctx := rest[sep+2:]
		if path == "" || ctx == "" {
			return "", "", false
		}
		return filepath.Clean(path), ctx, true
	}
	return "", "", false
}

// Manager coordinates multiple kubeconfig sources and maintains a pool of live
// Kubernetes clients so switching between already-connected clusters is instant
// and independent kubeconfig files never collide on context names.
type Manager struct {
	mu       sync.RWMutex
	sources  []string           // explicit kubeconfig file paths, cleaned & deduplicated
	clients  map[string]*Client // live connected clients keyed by clusterID
	activeID string
}

// NewManager returns an empty cluster manager with no explicit sources and no
// active connections.
func NewManager() *Manager {
	return &Manager{
		clients: make(map[string]*Client),
	}
}

// SetExplicitSources replaces the list of explicit kubeconfig file paths,
// trimming, cleaning, deduplicating, and ignoring empty entries while
// preserving insertion order.
func (m *Manager) SetExplicitSources(paths []string) {
	clean := make([]string, 0, len(paths))
	for _, p := range paths {
		p = strings.TrimSpace(p)
		if p == "" {
			continue
		}
		p = filepath.Clean(p)
		if containsPath(clean, p) {
			continue
		}
		clean = append(clean, p)
	}
	m.mu.Lock()
	m.sources = clean
	m.mu.Unlock()
}

// ExplicitSources returns a copy of the configured explicit kubeconfig paths.
func (m *Manager) ExplicitSources() []string {
	m.mu.RLock()
	defer m.mu.RUnlock()
	out := make([]string, len(m.sources))
	copy(out, m.sources)
	return out
}

// AddSource registers an explicit kubeconfig file path (if not already present)
// and returns its inspected KubeconfigSource status.
func (m *Manager) AddSource(path string) (KubeconfigSource, error) {
	trimmed := strings.TrimSpace(path)
	if trimmed == "" {
		return KubeconfigSource{}, fmt.Errorf("kubeconfig path cannot be empty")
	}
	clean := filepath.Clean(trimmed)

	m.mu.Lock()
	canonical := clean
	found := false
	for _, existing := range m.sources {
		if samePath(existing, clean) {
			canonical = existing
			found = true
			break
		}
	}
	if !found {
		m.sources = append(m.sources, clean)
	}
	m.mu.Unlock()

	src, _ := inspectExplicitSource(canonical)
	return src, nil
}

// RemoveSource removes an explicit kubeconfig source, disconnects and removes
// every pooled client originating from it, and clears the active cluster if it
// belonged to that source. Removing the default source is refused.
func (m *Manager) RemoveSource(sourceID string) (removed bool, disconnectedIDs []string) {
	sourceID = strings.TrimSpace(sourceID)
	if sourceID == "" || sourceID == DefaultSourceID {
		return false, nil
	}
	target := filepath.Clean(sourceID)

	m.mu.Lock()
	defer m.mu.Unlock()

	idx := -1
	for i, existing := range m.sources {
		if samePath(existing, target) {
			idx = i
			break
		}
	}
	if idx < 0 {
		return false, nil
	}

	m.sources = append(m.sources[:idx], m.sources[idx+1:]...)

	for id, c := range m.clients {
		src, _, ok := ParseClusterID(id)
		if !ok || src == DefaultSourceID || !samePath(src, target) {
			continue
		}
		if c != nil {
			c.Disconnect()
		}
		delete(m.clients, id)
		disconnectedIDs = append(disconnectedIDs, id)
		if m.activeID == id {
			m.activeID = ""
		}
	}
	sort.Strings(disconnectedIDs)
	return true, disconnectedIDs
}

// Sources returns the inspected status of every configured kubeconfig source:
// the default source (included when it exists, when KUBECONFIG is set, or when
// no explicit sources exist) followed by each explicit source.
func (m *Manager) Sources() []KubeconfigSource {
	explicit := m.ExplicitSources()

	defSrc, _, defSinglePath := inspectDefaultSource()
	includeDefault := defSrc.Exists || defSrc.Source == "env" || len(explicit) == 0

	out := make([]KubeconfigSource, 0, len(explicit)+1)
	if includeDefault {
		out = append(out, defSrc)
	}

	for _, p := range explicit {
		if includeDefault && defSrc.Exists && defSinglePath != "" && samePath(p, defSinglePath) {
			continue
		}
		src, _ := inspectExplicitSource(p)
		out = append(out, src)
	}
	return out
}

// Clusters scans each readable kubeconfig source independently and returns the
// discovered clusters enriched with live connection state. Separate explicit
// files are never merged, so identical context names across different files
// remain distinct clusters. Broken or missing sources are skipped gracefully.
func (m *Manager) Clusters() ([]ClusterInfo, error) {
	m.mu.RLock()
	explicit := make([]string, len(m.sources))
	copy(explicit, m.sources)
	activeID := m.activeID
	clientsCopy := make(map[string]*Client, len(m.clients))
	for id, c := range m.clients {
		clientsCopy[id] = c
	}
	m.mu.RUnlock()

	defSrc, defRaw, defSinglePath := inspectDefaultSource()
	includeDefault := defSrc.Exists || defSrc.Source == "env" || len(explicit) == 0

	var (
		out       []ClusterInfo
		succeeded int
		firstErr  error
	)

	appendSource := func(src KubeconfigSource, raw *clientcmdapi.Config, label string) {
		if !src.Exists {
			return
		}
		if src.Error != "" {
			if firstErr == nil {
				firstErr = fmt.Errorf("read kubeconfig %s: %s", src.Path, src.Error)
			}
			return
		}
		if raw == nil {
			return
		}
		succeeded++
		for name := range raw.Contexts {
			id := MakeClusterID(src.ID, name)
			client := clientsCopy[id]
			connected := client != nil
			version := ""
			if connected {
				version = client.ServerVersion()
			}
			out = append(out, buildClusterInfoFromRaw(
				src.ID,
				name,
				raw,
				src.Path,
				label,
				connected,
				id == activeID,
				version,
			))
		}
	}

	if includeDefault {
		appendSource(defSrc, defRaw, defaultSourceLabel(defSrc.Source))
	}

	for _, p := range explicit {
		if includeDefault && defSrc.Exists && defSinglePath != "" && samePath(p, defSinglePath) {
			continue
		}
		src, raw := inspectExplicitSource(p)
		appendSource(src, raw, filepath.Base(src.Path))
	}

	if succeeded == 0 && firstErr != nil {
		return nil, firstErr
	}

	sort.Slice(out, func(i, j int) bool {
		if out[i].Name != out[j].Name {
			return out[i].Name < out[j].Name
		}
		if out[i].SourceLabel != out[j].SourceLabel {
			return out[i].SourceLabel < out[j].SourceLabel
		}
		return out[i].ID < out[j].ID
	})

	if out == nil {
		out = []ClusterInfo{}
	}
	return out, nil
}

// Connect activates clusterID. When forceReconnect is false and a live client
// already exists in the pool for clusterID, it switches immediately without a
// network round-trip. When forceReconnect is true (or the cluster is not yet
// connected), it dials and probes the cluster; on failure, existing healthy
// connections remain untouched unless forceReconnect failed on the currently
// active cluster, in which case that dead active connection is torn down.
func (m *Manager) Connect(clusterID string, forceReconnect bool) (ClusterInfo, error) {
	sourceID, contextName, ok := ParseClusterID(clusterID)
	if !ok {
		return ClusterInfo{}, fmt.Errorf("invalid cluster id %q", clusterID)
	}

	m.mu.Lock()
	sourceID = m.canonicalizeSourceLocked(sourceID)
	canonicalID := MakeClusterID(sourceID, contextName)
	if !forceReconnect {
		if existing, exists := m.clients[canonicalID]; exists && existing != nil {
			m.activeID = canonicalID
			m.mu.Unlock()
			return buildClusterInfoFromClient(sourceID, contextName, existing, true), nil
		}
	}
	m.mu.Unlock()

	c := NewClient()
	if sourceID != DefaultSourceID {
		c.SetKubeconfigPath(sourceID)
	}
	if _, err := c.Connect(contextName); err != nil {
		if forceReconnect {
			m.mu.Lock()
			if m.activeID == canonicalID {
				if old, exists := m.clients[canonicalID]; exists && old != nil {
					old.Disconnect()
				}
				delete(m.clients, canonicalID)
				m.activeID = ""
			}
			m.mu.Unlock()
		}
		return ClusterInfo{}, err
	}

	m.mu.Lock()
	if old, exists := m.clients[canonicalID]; exists && old != nil && old != c {
		old.Disconnect()
	}
	m.clients[canonicalID] = c
	m.activeID = canonicalID
	m.mu.Unlock()

	return buildClusterInfoFromClient(sourceID, contextName, c, true), nil
}

// Disconnect closes and removes the pooled client for clusterID. If clusterID
// was active, the active cluster is cleared and wasActive is true.
func (m *Manager) Disconnect(clusterID string) (wasActive bool) {
	m.mu.Lock()
	defer m.mu.Unlock()

	key := clusterID
	if sourceID, ctxName, ok := ParseClusterID(clusterID); ok {
		key = MakeClusterID(m.canonicalizeSourceLocked(sourceID), ctxName)
	}

	if c, exists := m.clients[key]; exists {
		if c != nil {
			c.Disconnect()
		}
		delete(m.clients, key)
	}
	if m.activeID == key {
		m.activeID = ""
		wasActive = true
	}
	return wasActive
}

// ActiveClient returns the currently active Client or an error if disconnected.
func (m *Manager) ActiveClient() (*Client, error) {
	m.mu.RLock()
	defer m.mu.RUnlock()
	if m.activeID == "" {
		return nil, fmt.Errorf("not connected to a cluster")
	}
	c, ok := m.clients[m.activeID]
	if !ok || c == nil {
		return nil, fmt.Errorf("not connected to a cluster")
	}
	return c, nil
}

// ActiveClusterID returns the canonical ID of the active cluster, or "".
func (m *Manager) ActiveClusterID() string {
	m.mu.RLock()
	defer m.mu.RUnlock()
	return m.activeID
}

// ClientFor returns the pooled Client for clusterID, or an error if that
// cluster is not currently connected.
func (m *Manager) ClientFor(clusterID string) (*Client, error) {
	m.mu.RLock()
	defer m.mu.RUnlock()

	key := clusterID
	if sourceID, ctxName, ok := ParseClusterID(clusterID); ok {
		key = MakeClusterID(m.canonicalizeSourceLocked(sourceID), ctxName)
	}

	c, ok := m.clients[key]
	if !ok || c == nil {
		return nil, fmt.Errorf("cluster %q is not connected", clusterID)
	}
	return c, nil
}

// ClusterInfoByID returns metadata and live connection state for clusterID if
// it is either currently connected or present in its kubeconfig source.
func (m *Manager) ClusterInfoByID(clusterID string) (ClusterInfo, bool) {
	sourceID, contextName, ok := ParseClusterID(clusterID)
	if !ok {
		return ClusterInfo{}, false
	}

	m.mu.RLock()
	sourceID = m.canonicalizeSourceLocked(sourceID)
	canonicalID := MakeClusterID(sourceID, contextName)
	client := m.clients[canonicalID]
	active := m.activeID == canonicalID
	m.mu.RUnlock()

	if client != nil {
		return buildClusterInfoFromClient(sourceID, contextName, client, active), true
	}

	if sourceID == DefaultSourceID {
		src, raw, _ := inspectDefaultSource()
		if raw == nil {
			return ClusterInfo{}, false
		}
		if _, exists := raw.Contexts[contextName]; !exists {
			return ClusterInfo{}, false
		}
		return buildClusterInfoFromRaw(
			DefaultSourceID,
			contextName,
			raw,
			src.Path,
			defaultSourceLabel(src.Source),
			false,
			active,
			"",
		), true
	}

	src, raw := inspectExplicitSource(sourceID)
	if raw == nil {
		return ClusterInfo{}, false
	}
	if _, exists := raw.Contexts[contextName]; !exists {
		return ClusterInfo{}, false
	}
	return buildClusterInfoFromRaw(
		src.ID,
		contextName,
		raw,
		src.Path,
		filepath.Base(src.Path),
		false,
		active,
		"",
	), true
}

// ConnectedIDs returns a sorted slice of cluster IDs with live pooled clients.
func (m *Manager) ConnectedIDs() []string {
	m.mu.RLock()
	ids := make([]string, 0, len(m.clients))
	for id := range m.clients {
		ids = append(ids, id)
	}
	m.mu.RUnlock()
	sort.Strings(ids)
	return ids
}

func (m *Manager) canonicalizeSourceLocked(sourceID string) string {
	if sourceID == "" || sourceID == DefaultSourceID {
		return DefaultSourceID
	}
	clean := filepath.Clean(sourceID)
	for _, existing := range m.sources {
		if samePath(existing, clean) {
			return existing
		}
	}
	return clean
}

func inspectDefaultSource() (KubeconfigSource, *clientcmdapi.Config, string) {
	src := KubeconfigSource{
		ID: DefaultSourceID,
	}
	var singlePath string
	if env := os.Getenv("KUBECONFIG"); env != "" {
		files := filepath.SplitList(env)
		nonEmpty := make([]string, 0, len(files))
		exists := false
		for _, f := range files {
			if f == "" {
				continue
			}
			nonEmpty = append(nonEmpty, f)
			if fileExists(f) {
				exists = true
			}
		}
		src.Path = strings.Join(nonEmpty, "; ")
		src.Source = "env"
		src.Exists = exists
		if len(nonEmpty) == 1 {
			singlePath = filepath.Clean(nonEmpty[0])
		}
	} else {
		def := clientcmd.RecommendedHomeFile
		src.Path = def
		src.Source = "default"
		src.Exists = fileExists(def)
		singlePath = filepath.Clean(def)
	}

	if !src.Exists {
		return src, nil, singlePath
	}

	rules := clientcmd.NewDefaultClientConfigLoadingRules()
	raw, err := clientcmd.NewNonInteractiveDeferredLoadingClientConfig(rules, &clientcmd.ConfigOverrides{}).RawConfig()
	if err != nil {
		src.Error = err.Error()
		return src, nil, singlePath
	}
	src.ContextCount = len(raw.Contexts)
	return src, &raw, singlePath
}

func inspectExplicitSource(path string) (KubeconfigSource, *clientcmdapi.Config) {
	clean := filepath.Clean(path)
	src := KubeconfigSource{
		ID:     clean,
		Path:   clean,
		Source: "explicit",
		Exists: fileExists(clean),
	}
	if !src.Exists {
		return src, nil
	}

	rules := &clientcmd.ClientConfigLoadingRules{ExplicitPath: clean}
	raw, err := clientcmd.NewNonInteractiveDeferredLoadingClientConfig(rules, &clientcmd.ConfigOverrides{}).RawConfig()
	if err != nil {
		src.Error = err.Error()
		return src, nil
	}
	src.ContextCount = len(raw.Contexts)
	return src, &raw
}

func defaultSourceLabel(sourceKind string) string {
	if sourceKind == "env" {
		return "KUBECONFIG"
	}
	return "~/.kube/config"
}

func defaultSourcePathAndLabel() (string, string) {
	if env := os.Getenv("KUBECONFIG"); env != "" {
		files := filepath.SplitList(env)
		nonEmpty := make([]string, 0, len(files))
		for _, f := range files {
			if f != "" {
				nonEmpty = append(nonEmpty, f)
			}
		}
		return strings.Join(nonEmpty, "; "), "KUBECONFIG"
	}
	return clientcmd.RecommendedHomeFile, "~/.kube/config"
}

func buildClusterInfoFromClient(sourceID, contextName string, c *Client, active bool) ClusterInfo {
	c.mu.RLock()
	raw := c.rawConfig
	version := c.serverVersion
	c.mu.RUnlock()

	var sourcePath, sourceLabel string
	if sourceID == DefaultSourceID {
		sourcePath, sourceLabel = defaultSourcePathAndLabel()
	} else {
		sourcePath = sourceID
		sourceLabel = filepath.Base(sourceID)
	}

	return buildClusterInfoFromRaw(
		sourceID,
		contextName,
		&raw,
		sourcePath,
		sourceLabel,
		true,
		active,
		version,
	)
}

func buildClusterInfoFromRaw(
	sourceID, contextName string,
	raw *clientcmdapi.Config,
	sourcePath, sourceLabel string,
	connected, active bool,
	serverVersion string,
) ClusterInfo {
	info := ClusterInfo{
		ID:            MakeClusterID(sourceID, contextName),
		Name:          contextName,
		DisplayName:   contextName,
		SourceID:      sourceID,
		SourcePath:    sourcePath,
		SourceLabel:   sourceLabel,
		Connected:     connected,
		Active:        active,
		ServerVersion: serverVersion,
	}
	if raw != nil {
		info.Current = contextName == raw.CurrentContext
		if ctx, ok := raw.Contexts[contextName]; ok && ctx != nil {
			info.Cluster = ctx.Cluster
			info.User = ctx.AuthInfo
			info.Namespace = ctx.Namespace
			if cl, ok := raw.Clusters[ctx.Cluster]; ok && cl != nil {
				info.Server = cl.Server
			}
		}
	}
	return info
}

func samePath(a, b string) bool {
	ca, cb := filepath.Clean(a), filepath.Clean(b)
	if runtime.GOOS == "windows" {
		return strings.EqualFold(ca, cb)
	}
	return ca == cb
}

func containsPath(list []string, target string) bool {
	for _, p := range list {
		if samePath(p, target) {
			return true
		}
	}
	return false
}
