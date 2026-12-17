// Pixmark: put text and pictures - a signature, a stamp - on top
// of an image, straight from the folders where the images already live.
// The interface is plain HTML, CSS and JavaScript in frontend/, shown in the
// system webview by Wails; reading folders, thumbnails, saving, PDF and the
// clipboard are Go.
package main

import (
	"crypto/sha256"
	"embed"
	"flag"
	"fmt"
	"os"
	"path/filepath"

	"github.com/wailsapp/wails/v2"
	"github.com/wailsapp/wails/v2/pkg/options"
	"github.com/wailsapp/wails/v2/pkg/options/assetserver"
	"github.com/wailsapp/wails/v2/pkg/options/linux"

	"github.com/goragodwiriya/pixmark/internal/config"
	"github.com/goragodwiriya/pixmark/internal/library"
)

// Version is stamped at build time (-ldflags "-X main.Version=...").
var Version = "dev"

//go:embed all:frontend
var files embed.FS

type launchOptions struct {
	configDir string
	cacheDir  string
	serve     string
	version   bool
	file      string
}

func parseLaunch(args []string, cwd string) (launchOptions, error) {
	var launch launchOptions
	flags := flag.NewFlagSet("pixmark", flag.ContinueOnError)
	flags.StringVar(&launch.configDir, "config", "", "config folder (default: <user config dir>/pixmark)")
	flags.StringVar(&launch.cacheDir, "cache", "", "thumbnail cache folder (default: <user cache dir>/pixmark/thumbs)")
	flags.StringVar(&launch.serve, "serve", "", "run in the browser instead of a window, e.g. --serve 127.0.0.1:8765")
	flags.BoolVar(&launch.version, "version", false, "print the version and exit")
	if err := flags.Parse(args); err != nil {
		return launch, err
	}
	if flags.NArg() > 1 {
		return launch, fmt.Errorf("expected at most one image")
	}
	if flags.NArg() == 1 {
		path := flags.Arg(0)
		if !filepath.IsAbs(path) && cwd != "" {
			path = filepath.Join(cwd, path)
		}
		path, err := filepath.Abs(path)
		if err != nil {
			return launch, err
		}
		if info, err := os.Stat(path); err != nil || info.IsDir() || !library.IsImage(path) {
			return launch, fmt.Errorf("%q is not an image this app opens", path)
		}
		launch.file = path
	}
	return launch, nil
}

func main() {
	cwd, _ := os.Getwd()
	launch, err := parseLaunch(os.Args[1:], cwd)
	if err == flag.ErrHelp {
		return
	}
	if err != nil {
		die(err)
	}
	if launch.version {
		fmt.Println("pixmark", Version)
		return
	}

	if launch.configDir == "" && launch.cacheDir == "" {
		// The app was called img-editor before: keep the user's folders.
		config.MoveLegacyDirs(config.DefaultBases()...)
	}
	app, err := NewApp(launch.configDir, launch.cacheDir, launch.serve == "")
	if err != nil {
		die(err)
	}
	handler, err := newAssetHandler(app, files)
	if err != nil {
		die(err)
	}
	if launch.file != "" {
		app.pending = launch.file
		app.allow(launch.file)
	}

	if launch.serve != "" {
		die(serve(launch.serve, app, handler))
	}

	// One window per config profile: opening an image from the file manager
	// while the app runs hands it to the open window.
	profile, _ := filepath.Abs(app.store.Dir)
	lock := &options.SingleInstanceLock{
		UniqueId: fmt.Sprintf("pixmark_%x", sha256.Sum256([]byte(profile))),
		OnSecondInstanceLaunch: func(data options.SecondInstanceData) {
			next, err := parseLaunch(data.Args, data.WorkingDirectory)
			if err == nil {
				app.activate(next.file)
			}
		},
	}
	icon, _ := files.ReadFile("frontend/assets/icons/icon-512.png")
	err = wails.Run(&options.App{
		Title:     "Pixmark",
		Width:     1440,
		Height:    900,
		MinWidth:  900,
		MinHeight: 560,
		AssetServer: &assetserver.Options{
			Handler: handler,
		},
		BackgroundColour:   app.background(),
		OnStartup:          app.startup,
		OnBeforeClose:      app.beforeClose,
		OnShutdown:         app.shutdown,
		SingleInstanceLock: lock,
		Bind:               []interface{}{app},
		DragAndDrop: &options.DragAndDrop{
			EnableFileDrop: true,
		},
		Linux: &linux.Options{
			Icon:             icon,
			WebviewGpuPolicy: linux.WebviewGpuPolicyOnDemand,
			ProgramName:      "pixmark",
		},
	})
	if err != nil {
		die(err)
	}
}

func die(err error) {
	if err == nil {
		os.Exit(0)
	}
	fmt.Fprintln(os.Stderr, "pixmark:", err)
	os.Exit(1)
}
