package main

import (
	"embed"
	"fmt"
	"io/fs"
	"log/slog"
	"os"
	"runtime/debug"

	"qbi/internal/logging"
	"qbi/internal/version"

	"github.com/wailsapp/wails/v3/pkg/application"
)

//go:embed all:frontend/dist
var assets embed.FS

func main() {
	cfg, cfgErr := logging.Load()
	closer, err := logging.Setup(cfg)
	if err != nil {
		fmt.Fprintf(os.Stderr, "logging setup failed: %v\n", err)
		closer = nil
	} else {
		defer closer.Close()
	}
	if cfgErr != nil {
		slog.Warn("using built-in log profile", "error", cfgErr)
	}

	defer func() {
		if r := recover(); r != nil {
			slog.Error("panic", "panic", fmt.Sprint(r), "stack", string(debug.Stack()))
			panic(r)
		}
	}()

	slog.Info("qbi starting",
		"version", version.Version,
		"channel", version.ChannelOf(version.Version),
		"commit", version.Commit,
	)

	distFS, err := fs.Sub(assets, "frontend/dist")
	if err != nil {
		slog.Error("frontend assets unavailable", "error", err)
		return
	}

	app := NewApp()
	service := NewService(app)

	wailsApp := application.New(application.Options{
		Name:        "QBI",
		Description: "A lightweight, simple (and accessible) Kubernetes inspector",
		Services: []application.Service{
			application.NewService(service),
		},
		Assets: application.AssetOptions{
			Handler: application.AssetFileServerFS(distFS),
		},
		OnShutdown: func() {
			service.Shutdown()
		},
	})
	app.wailsApp = wailsApp
	app.window = wailsApp.Window.NewWithOptions(application.WebviewWindowOptions{
		Title:     defaultWindowTitle,
		Width:     1200,
		Height:    800,
		MinWidth:  768,
		MinHeight: 480,
		URL:       "/",
	})

	if err := wailsApp.Run(); err != nil {
		slog.Error("wails run failed", "error", err)
	}

	slog.Info("qbi exiting")
}
