package main

import (
	"context"
	"sync"

	"qbi/internal/kube"

	"github.com/wailsapp/wails/v3/pkg/application"
)

// App holds application-wide state and the Wails v3 application/window handles.
type App struct {
	ctx      context.Context
	wailsApp *application.App
	window   *application.WebviewWindow

	kube    *kube.Client
	mgrMu   sync.Mutex
	manager *kube.Manager
}

// NewApp constructs the App with an unconnected Kubernetes client and an empty
// multi-cluster manager.
func NewApp() *App {
	return &App{
		kube:    kube.NewClient(),
		manager: kube.NewManager(),
	}
}

// kubeManager returns the App's multi-cluster Manager, lazily initializing it
// so tests that construct &App{} directly still work.
func (a *App) kubeManager() *kube.Manager {
	a.mgrMu.Lock()
	defer a.mgrMu.Unlock()
	if a.manager == nil {
		a.manager = kube.NewManager()
	}
	return a.manager
}

// activeKube returns the currently active cluster's Client from the manager
// pool, falling back to the legacy single Client when no pooled cluster is
// active (e.g. disconnected state, pure YAML rendering, or legacy tests).
func (a *App) activeKube() *kube.Client {
	if a.manager != nil {
		if c, err := a.manager.ActiveClient(); err == nil && c != nil {
			return c
		}
	}
	if a.kube != nil {
		return a.kube
	}
	return kube.NewClient()
}

// startup stores the Wails lifecycle context and restores any previously chosen
// kubeconfig files so the user does not have to re-select them every launch.
func (a *App) startup(ctx context.Context) {
	a.ctx = ctx

	s := loadSettings()
	if s.KubeconfigPath != "" {
		a.kube.SetKubeconfigPath(s.KubeconfigPath)
	}
	if paths := effectiveKubeconfigPaths(s); len(paths) > 0 {
		a.kubeManager().SetExplicitSources(paths)
	}
}
