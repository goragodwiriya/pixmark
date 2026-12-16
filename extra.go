package main

import (
	"context"
	"encoding/base64"
	"io"
	"mime"
	"net/http"
	"net/url"
	"os"
	"path"
	"path/filepath"
	"sort"
	"strings"
	"time"

	"github.com/wailsapp/wails/v2/pkg/runtime"

	"github.com/goragodwiriya/editor/internal/encode"
	"github.com/goragodwiriya/editor/internal/pdf"
)

// mkdir makes a folder for slices or a batch run. With unique, an existing
// folder is not reused: " (2)", " (3)"... is added instead.
func (a *App) mkdir(dir string, unique bool) (any, error) {
	if dir == "" || !filepath.IsAbs(dir) {
		return nil, fail("err.need_absolute")
	}
	dir = filepath.Clean(dir)
	if unique {
		dir = uniquePath(dir)
	}
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return nil, fail("err.save", err.Error())
	}
	return map[string]any{"path": dir}, nil
}

// encodedSize tells the export panel how big a WebP or AVIF would be.
func (a *App) encodedSize(p args) (any, error) {
	data, err := base64.StdEncoding.DecodeString(p.str("data"))
	if err != nil || len(data) == 0 {
		return nil, fail("err.bad_request")
	}
	out, err := encode.FromPNG(data, p.str("format"), p.int("quality"))
	if err != nil {
		return nil, fail("err.save", err.Error())
	}
	return len(out), nil
}

// encodeOnly turns page output into the asked format without writing it, for
// downloads in the browser (--serve) where there is no save dialog.
func (a *App) encodeOnly(p args) (any, error) {
	data, err := base64.StdEncoding.DecodeString(p.str("data"))
	if err != nil || len(data) == 0 {
		return nil, fail("err.bad_request")
	}
	switch p.str("format") {
	case "pdf":
		data, err = pdf.FromJPEG(data, p.str("pdfPage"))
	case "webp", "avif":
		data, err = encode.FromPNG(data, p.str("format"), p.int("quality"))
	case "jpg", "png":
	default:
		return nil, fail("err.bad_request")
	}
	if err != nil {
		return nil, fail("err.save", err.Error())
	}
	return base64.StdEncoding.EncodeToString(data), nil
}

func (a *App) pickFolder(title, dir string) (any, error) {
	if !a.gui {
		return nil, fail("err.need_path")
	}
	if dir == "" || !dirExists(dir) {
		dir, _ = os.UserHomeDir()
	}
	chosen, err := runtime.OpenDirectoryDialog(a.ctx, runtime.OpenDialogOptions{
		Title: title, DefaultDirectory: dir, CanCreateDirectories: true,
	})
	if err != nil {
		return nil, err
	}
	if chosen == "" {
		return map[string]any{"cancelled": true}, nil
	}
	return map[string]any{"path": chosen}, nil
}

const maxDownload = 60 << 20

// fetchImage downloads a picture from the web for "open from address". The
// bytes go back to the page, which opens them as an unsaved picture: nothing
// is written to disk until the user saves.
func fetchImage(raw string) (any, error) {
	u, err := url.Parse(strings.TrimSpace(raw))
	if err != nil || (u.Scheme != "http" && u.Scheme != "https") || u.Host == "" {
		return nil, fail("err.bad_url")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 45*time.Second)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, u.String(), nil)
	if err != nil {
		return nil, fail("err.bad_url")
	}
	req.Header.Set("User-Agent", "img-editor/"+Version)
	req.Header.Set("Accept", "image/avif,image/webp,image/png,image/jpeg,image/*;q=0.8")
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		return nil, fail("err.download", err.Error())
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusOK {
		return nil, fail("err.download", res.Status)
	}
	data, err := io.ReadAll(io.LimitReader(res.Body, maxDownload+1))
	if err != nil {
		return nil, fail("err.download", err.Error())
	}
	if len(data) > maxDownload {
		return nil, fail("err.download", "too large")
	}
	ctype := http.DetectContentType(data)
	if !strings.HasPrefix(ctype, "image/") {
		// DetectContentType does not know AVIF; trust a header that says image.
		if h, _, _ := mime.ParseMediaType(res.Header.Get("Content-Type")); strings.HasPrefix(h, "image/") {
			ctype = h
		} else {
			return nil, fail("err.not_image")
		}
	}
	name := path.Base(u.Path)
	if name == "" || name == "/" || name == "." {
		name = "image"
	}
	return map[string]any{
		"name": name,
		"type": ctype,
		"data": base64.StdEncoding.EncodeToString(data),
	}, nil
}

// pluginsDir holds the user's own page plugins (see README): .js files that
// call Editor.plugin.register.
func (a *App) pluginsDir() string { return filepath.Join(a.store.Dir, "plugins") }

func (a *App) plugins() []string {
	items, err := os.ReadDir(a.pluginsDir())
	if err != nil {
		return []string{}
	}
	out := []string{}
	for _, it := range items {
		if !it.IsDir() && strings.EqualFold(filepath.Ext(it.Name()), ".js") && !strings.HasPrefix(it.Name(), ".") {
			out = append(out, it.Name())
		}
	}
	sort.Strings(out)
	return out
}

// servePlugin serves one file of the plugins folder, and nothing outside it.
func (a *App) servePlugin(w http.ResponseWriter, r *http.Request) {
	name := strings.TrimPrefix(r.URL.Path, "/plugins/")
	if name == "" || strings.ContainsAny(name, `/\`) || strings.HasPrefix(name, ".") || !strings.EqualFold(filepath.Ext(name), ".js") {
		http.NotFound(w, r)
		return
	}
	data, err := os.ReadFile(filepath.Join(a.pluginsDir(), name))
	if err != nil {
		http.NotFound(w, r)
		return
	}
	w.Header().Set("Content-Type", "text/javascript; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	_, _ = w.Write(data)
}
