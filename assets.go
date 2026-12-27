package main

import (
	"bytes"
	"embed"
	"encoding/json"
	"fmt"
	"html/template"
	"io/fs"
	"net/http"
	"os"
	"strconv"
	"strings"

	"github.com/wailsapp/wails/v2/pkg/options"

	"github.com/goragodwiriya/pixmark/internal/library"
)

var languages = []string{"th", "en"}

// detectLanguage picks th or en from the environment for a fresh install.
func detectLanguage() string {
	for _, key := range []string{"LC_ALL", "LC_MESSAGES", "LANG", "LANGUAGE"} {
		if v := strings.ToLower(os.Getenv(key)); v != "" {
			if strings.HasPrefix(v, "en") {
				return "en"
			}
			return "th"
		}
	}
	return "th"
}

func (a *App) language() string {
	code := a.store.Settings().Language
	for _, l := range languages {
		if l == code {
			return code
		}
	}
	return detectLanguage()
}

// newAssetHandler serves the page, its static files, and the user's images
// (whole, or as cached thumbnails).
func newAssetHandler(app *App, files embed.FS) (http.Handler, error) {
	static, err := fs.Sub(files, "frontend")
	if err != nil {
		return nil, err
	}
	page, err := template.ParseFS(files, "frontend/index.html")
	if err != nil {
		return nil, err
	}
	bundles := map[string]json.RawMessage{}
	for _, code := range languages {
		data, err := fs.ReadFile(files, "frontend/lang/"+code+".json")
		if err != nil {
			return nil, err
		}
		if !json.Valid(data) {
			return nil, fmt.Errorf("frontend/lang/%s.json is not valid JSON", code)
		}
		bundles[code] = data
	}
	fileServer := http.FileServer(http.FS(static))

	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch {
		case r.URL.Path == "/" || r.URL.Path == "/index.html":
			app.servePage(w, page, bundles)
		case r.URL.Path == "/file":
			app.serveFile(w, r)
		case r.URL.Path == "/thumb":
			app.serveThumb(w, r)
		case strings.HasPrefix(r.URL.Path, "/plugins/"):
			app.servePlugin(w, r)
		case strings.HasPrefix(r.URL.Path, "/gfont/"):
			app.serveFont(w, r)
		case strings.HasPrefix(r.URL.Path, "/assets/"):
			w.Header().Set("Cache-Control", "no-cache")
			fileServer.ServeHTTP(w, r)
		default:
			http.NotFound(w, r)
		}
	}), nil
}

// background is the window colour before the page paints, so the dark theme
// does not open with a white flash.
func (a *App) background() *options.RGBA {
	if a.store.Settings().Theme == "light" {
		return &options.RGBA{R: 0xf4, G: 0xf5, B: 0xf7, A: 255}
	}
	return &options.RGBA{R: 0x16, G: 0x18, B: 0x1d, A: 255}
}

func (a *App) servePage(w http.ResponseWriter, page *template.Template, bundles map[string]json.RawMessage) {
	code := a.language()
	boot, _ := json.Marshal(map[string]any{
		"lang":    code,
		"strings": bundles[code],
	})
	var out bytes.Buffer
	err := page.Execute(&out, map[string]any{
		"Lang":    code,
		"Theme":   a.store.Settings().Theme,
		"Version": Version,
		"Boot":    template.JS(boot),
	})
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	_, _ = w.Write(out.Bytes())
}

// imageHeaders: only image types are served, with a policy that forbids
// anything else, so no file can ever run script inside the app.
func imageHeaders(w http.ResponseWriter, contentType string) {
	h := w.Header()
	h.Set("Content-Type", contentType)
	h.Set("X-Content-Type-Options", "nosniff")
	h.Set("Content-Security-Policy", "default-src 'none'; sandbox")
	// The page adds the file's mtime to the URL, so a changed file gets a
	// new URL and the cache never serves a stale picture.
	h.Set("Cache-Control", "private, max-age=3600")
}

func (a *App) serveFile(w http.ResponseWriter, r *http.Request) {
	path := r.URL.Query().Get("path")
	contentType := library.ContentType(path)
	if contentType == "" {
		http.Error(w, "not an image", http.StatusUnsupportedMediaType)
		return
	}
	if !a.canRead(path) {
		http.Error(w, "not allowed", http.StatusForbidden)
		return
	}
	f, err := os.Open(path)
	if err != nil {
		http.Error(w, "not found", http.StatusNotFound)
		return
	}
	defer f.Close()
	info, err := f.Stat()
	if err != nil || info.IsDir() {
		http.Error(w, "not found", http.StatusNotFound)
		return
	}
	imageHeaders(w, contentType)
	http.ServeContent(w, r, "", info.ModTime(), f)
}

func (a *App) serveThumb(w http.ResponseWriter, r *http.Request) {
	path := r.URL.Query().Get("path")
	if library.ContentType(path) == "" || !a.canRead(path) {
		http.Error(w, "not allowed", http.StatusForbidden)
		return
	}
	size, _ := strconv.Atoi(r.URL.Query().Get("s"))
	data, contentType, err := a.thumbs.Get(path, size)
	if err != nil {
		http.Error(w, err.Error(), http.StatusUnprocessableEntity)
		return
	}
	imageHeaders(w, contentType)
	// The library controls thumbnail retention. Avoid a second disk cache
	// that would survive clearing the thumbnails in the app.
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("Content-Length", strconv.Itoa(len(data)))
	_, _ = w.Write(data)
}
