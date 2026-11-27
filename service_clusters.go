package main

import (
	"fmt"
	"log/slog"
	"strings"

	"qbi/internal/kube"
)

const defaultWindowTitle = "QBI - Kubernetes inspector"

// ListKubeconfigSources returns every configured kubeconfig source (the default
// lookup plus any explicitly added YAML files) with its readability status and
// discovered context count.
func (s *Service) ListKubeconfigSources() []kube.KubeconfigSource {
	return s.app.kubeManager().Sources()
}

// AddKubeconfigFiles opens a native multi-file picker so the user can add one
// or more kubeconfig (.yml/.yaml) files without replacing existing ones. The
// chosen paths are persisted and the updated source list is returned.
func (s *Service) AddKubeconfigFiles() ([]kube.KubeconfigSource, error) {
	if s.app.wailsApp == nil {
		return nil, s.opErr("AddKubeconfigFiles", fmt.Errorf("file dialog is unavailable"))
	}
	dlg := s.app.wailsApp.Dialog.OpenFile().
		SetTitle("Add kubeconfig files").
		AddFilter("Kubeconfig (*.yml;*.yaml;config)", "*.yml;*.yaml;config").
		AddFilter("All files (*.*)", "*.*")
	if s.app.window != nil {
		dlg.AttachToWindow(s.app.window)
	}
	paths, err := dlg.PromptForMultipleSelection()
	if err != nil {
		return nil, s.opErr("AddKubeconfigFiles", err)
	}
	if len(paths) == 0 {
		return s.app.kubeManager().Sources(), nil
	}
	m := s.app.kubeManager()
	for _, p := range paths {
		if _, err := m.AddSource(p); err != nil {
			return nil, s.opErr("AddKubeconfigFiles", err)
		}
	}
	s.persistExplicitSources()
	return m.Sources(), nil
}

// AddKubeconfigPath adds a single explicit kubeconfig file path to the
// multi-cluster manager and persists the updated source list.
func (s *Service) AddKubeconfigPath(path string) (kube.KubeconfigSource, error) {
	src, err := s.app.kubeManager().AddSource(path)
	if err != nil {
		return kube.KubeconfigSource{}, s.opErr("AddKubeconfigPath", err)
	}
	s.persistExplicitSources()
	return src, nil
}

// RemoveKubeconfigSource removes an explicitly added kubeconfig file from QBI
// (never deleting the file from disk). Any live cluster connections, watches,
// log streams and port forwards belonging to that source are stopped cleanly.
func (s *Service) RemoveKubeconfigSource(sourceID string) error {
	m := s.app.kubeManager()
	prevActive := m.ActiveClusterID()
	removed, disconnectedIDs := m.RemoveSource(sourceID)
	if !removed {
		return s.opErr("RemoveKubeconfigSource", fmt.Errorf("cannot remove kubeconfig source %q", sourceID))
	}
	for _, id := range disconnectedIDs {
		s.stopClusterLogStreams(id)
		s.stopClusterPortForwards(id)
		if id == prevActive {
			s.watcher.Stop()
		}
	}
	s.persistExplicitSources()
	s.updateWindowTitle()
	return nil
}

// ListClusters returns every cluster (context) discovered across all
// configured kubeconfig sources, enriched with live connection state and any
// saved user customisations (alias, environment badge, pinned flag).
func (s *Service) ListClusters() ([]kube.ClusterInfo, error) {
	clusters, err := s.app.kubeManager().Clusters()
	if err != nil {
		return nil, s.opErr("ListClusters", err)
	}
	st := loadSettings()
	for i := range clusters {
		clusters[i] = applyClusterPrefs(clusters[i], st.ClusterPrefs)
	}
	return clusters, nil
}

// ConnectCluster connects to or switches focus to clusterID. If a live client
// already exists in the manager pool, switching is instant and port forwards on
// other connected clusters keep running. Watches and log streams from the
// previously active cluster are stopped so stale events never leak across.
func (s *Service) ConnectCluster(clusterID string) (kube.ClusterInfo, error) {
	m := s.app.kubeManager()
	prevActive := m.ActiveClusterID()

	info, err := m.Connect(clusterID, false)
	if err != nil {
		return kube.ClusterInfo{}, s.opErr("ConnectCluster", err)
	}

	if prevActive != "" && prevActive != info.ID {
		s.watcher.Stop()
		s.stopClusterLogStreams(prevActive)
	}

	if err := updateSettings(func(st *settings) error {
		st.LastClusterID = info.ID
		return nil
	}); err != nil {
		slog.Warn("could not persist last cluster id", "error", err)
	}

	st := loadSettings()
	info = applyClusterPrefs(info, st.ClusterPrefs)
	s.updateWindowTitle()
	return info, nil
}

// ReconnectCluster forces a fresh connection and reachability probe for
// clusterID, replacing its pooled client and tearing down its existing port
// forwards, log streams and watches. If reconnecting the currently active
// cluster fails, the dead active connection is torn down cleanly.
func (s *Service) ReconnectCluster(clusterID string) (kube.ClusterInfo, error) {
	m := s.app.kubeManager()
	prevActive := m.ActiveClusterID()

	info, err := m.Connect(clusterID, true)
	if err != nil {
		if m.ActiveClusterID() == "" && prevActive != "" {
			s.watcher.Stop()
			s.stopClusterLogStreams(prevActive)
			s.stopClusterPortForwards(prevActive)
			s.updateWindowTitle()
		}
		return kube.ClusterInfo{}, s.opErr("ReconnectCluster", err)
	}

	s.watcher.Stop()
	if prevActive != "" && prevActive != info.ID {
		s.stopClusterLogStreams(prevActive)
	}
	s.stopClusterLogStreams(info.ID)
	s.stopClusterPortForwards(info.ID)

	if err := updateSettings(func(st *settings) error {
		st.LastClusterID = info.ID
		return nil
	}); err != nil {
		slog.Warn("could not persist last cluster id", "error", err)
	}

	st := loadSettings()
	info = applyClusterPrefs(info, st.ClusterPrefs)
	s.updateWindowTitle()
	return info, nil
}

// DisconnectCluster closes the pooled client for clusterID and stops its
// port forwards, log streams and (if it was active) background watches. It
// never silently switches to another cluster.
func (s *Service) DisconnectCluster(clusterID string) error {
	m := s.app.kubeManager()
	wasActive := m.Disconnect(clusterID)
	s.stopClusterLogStreams(clusterID)
	s.stopClusterPortForwards(clusterID)
	if wasActive {
		s.watcher.Stop()
		s.updateWindowTitle()
	}
	return nil
}

// UpdateClusterPrefs saves local display customisations (alias, environment
// tag, pin state) for clusterID and returns the updated ClusterInfo.
func (s *Service) UpdateClusterPrefs(clusterID string, prefs ClusterPrefs) (kube.ClusterInfo, error) {
	if _, _, ok := kube.ParseClusterID(clusterID); !ok {
		return kube.ClusterInfo{}, s.opErr("UpdateClusterPrefs", fmt.Errorf("invalid cluster id %q", clusterID))
	}
	prefs.Alias = strings.TrimSpace(prefs.Alias)
	prefs.Environment = strings.ToLower(strings.TrimSpace(prefs.Environment))
	if !validClusterEnvironment(prefs.Environment) {
		return kube.ClusterInfo{}, s.opErr("UpdateClusterPrefs", fmt.Errorf("invalid environment %q", prefs.Environment))
	}

	if err := updateSettings(func(st *settings) error {
		if st.ClusterPrefs == nil {
			st.ClusterPrefs = make(map[string]ClusterPrefs)
		}
		if prefs.Alias == "" && prefs.Environment == "" && !prefs.Pinned {
			delete(st.ClusterPrefs, clusterID)
		} else {
			st.ClusterPrefs[clusterID] = prefs
		}
		return nil
	}); err != nil {
		return kube.ClusterInfo{}, s.opErr("UpdateClusterPrefs", err)
	}

	st := loadSettings()
	info, ok := s.app.kubeManager().ClusterInfoByID(clusterID)
	if !ok {
		_, ctxName, _ := kube.ParseClusterID(clusterID)
		info = kube.ClusterInfo{ID: clusterID, Name: ctxName, DisplayName: ctxName}
	}
	info = applyClusterPrefs(info, st.ClusterPrefs)

	s.updateClusterPortForwardName(clusterID, info.DisplayName)
	if s.app.kubeManager().ActiveClusterID() == clusterID {
		s.updateWindowTitle()
	}
	return info, nil
}

func (s *Service) persistExplicitSources() {
	paths := s.app.kubeManager().ExplicitSources()
	err := updateSettings(func(st *settings) error {
		st.KubeconfigPaths = paths
		// Keep legacy KubeconfigPath aligned if the single legacy path was
		// removed so restarting never resurrects a deleted source.
		if st.KubeconfigPath != "" {
			keep := false
			for _, p := range paths {
				if strings.EqualFold(p, st.KubeconfigPath) {
					keep = true
					break
				}
			}
			if !keep {
				st.KubeconfigPath = ""
			}
		}
		return nil
	})
	if err != nil {
		slog.Warn("could not persist kubeconfig sources", "error", err)
	}
}

func (s *Service) activeClusterDisplayName() string {
	m := s.app.kubeManager()
	id := m.ActiveClusterID()
	if id != "" {
		st := loadSettings()
		if info, ok := m.ClusterInfoByID(id); ok {
			return applyClusterPrefs(info, st.ClusterPrefs).DisplayName
		}
		_, ctxName, _ := kube.ParseClusterID(id)
		return applyClusterPrefs(kube.ClusterInfo{ID: id, Name: ctxName}, st.ClusterPrefs).DisplayName
	}
	if s.app.kube != nil {
		return s.app.kube.CurrentContext()
	}
	return ""
}

func (s *Service) activeClusterConfirmLabel() string {
	m := s.app.kubeManager()
	id := m.ActiveClusterID()
	if id != "" {
		st := loadSettings()
		var info kube.ClusterInfo
		if found, ok := m.ClusterInfoByID(id); ok {
			info = applyClusterPrefs(found, st.ClusterPrefs)
		} else {
			_, ctxName, _ := kube.ParseClusterID(id)
			info = applyClusterPrefs(kube.ClusterInfo{ID: id, Name: ctxName}, st.ClusterPrefs)
		}
		if tag := envTagUpper(info.Environment); tag != "" {
			return fmt.Sprintf("%s [%s]", info.DisplayName, tag)
		}
		return info.DisplayName
	}
	if s.app.kube != nil {
		return s.app.kube.CurrentContext()
	}
	return ""
}

func (s *Service) updateWindowTitle() {
	if s.setWindowTitle == nil {
		return
	}
	if label := s.activeClusterConfirmLabel(); label != "" {
		s.setWindowTitle("QBI — " + label)
		return
	}
	s.setWindowTitle(defaultWindowTitle)
}

func envTagUpper(env string) string {
	switch env {
	case "production":
		return "PRODUCTION"
	case "staging":
		return "STAGING"
	case "development":
		return "DEV"
	case "local":
		return "LOCAL"
	default:
		return ""
	}
}
