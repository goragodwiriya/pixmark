package main

import (
	"context"
	"encoding/base64"
	"errors"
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

	"github.com/goragodwiriya/pixmark/internal/encode"
	"github.com/goragodwiriya/pixmark/internal/pdf"
	"github.com/goragodwiriya/pixmark/internal/scan"
)

// mkdir makes a folder for slices or a batch run. With unique, an existing
// folder is not reused: " (2)", " (3)"... is added instead.
func (a *App) mkdir(dir string, unique bool) (any, error) {
	if dir == "" || !filepath.IsAbs(dir) {
		return nil, fail("err.need_absolute")
	}
	dir = filepath.Clean(dir)
	var err error
	if unique {
		if err = os.MkdirAll(filepath.Dir(dir), 0o755); err == nil {
			dir, err = createUnique(dir, func(name string) error { return os.Mkdir(name, 0o755) })
		}
	} else {
		err = os.MkdirAll(dir, 0o755)
	}
	if err != nil {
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
		data, err = pdfFrom(data, p)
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

// pdfFrom makes the PDF: a print sheet laid out by the page ("sheet":
// {w, h, items, lines} in millimetres), or one of the page layouts.
func pdfFrom(data []byte, p args) ([]byte, error) {
	raw, ok := p["sheet"].(map[string]any)
	if !ok {
		return pdf.FromJPEG(data, p.str("pdfPage"))
	}
	quads := func(v any) [][4]float64 {
		list, _ := v.([]any)
		out := make([][4]float64, 0, len(list))
		for _, it := range list {
			nums, _ := it.([]any)
			if len(nums) != 4 {
				continue
			}
			var q [4]float64
			for i, n := range nums {
				q[i], _ = n.(float64)
			}
			out = append(out, q)
		}
		return out
	}
	num := func(v any) float64 { f, _ := v.(float64); return f }
	return pdf.FromJPEGSheet(data, pdf.Sheet{W: num(raw["w"]), H: num(raw["h"]), Items: quads(raw["items"]), Lines: quads(raw["lines"])})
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
	req.Header.Set("User-Agent", "Pixmark/"+Version)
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
// call Pixmark.plugin.register.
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

// ── scanners ───────────────────────────────────────────────────────────────

func scanList() (any, error) {
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	devices, notes := scan.List(ctx)
	return map[string]any{"devices": devices, "notes": notes}, nil
}

func scanProbe(addr string) (any, error) {
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	d, err := scan.Probe(ctx, addr)
	if err != nil {
		return nil, fail("err.scan_not_found")
	}
	return d, nil
}

func scanRun(p args) (any, error) {
	ctx, cancel := context.WithTimeout(context.Background(), 4*time.Minute)
	defer cancel()
	res, err := scan.Scan(ctx, p.str("id"), scan.Options{DPI: p.int("dpi"), Gray: p.bool("gray"), Card: p.bool("card")})
	if err != nil {
		if errors.Is(err, scan.ErrNotFound) {
			return nil, fail("err.scan_not_found")
		}
		return nil, fail("err.scan", err.Error())
	}
	if !strings.HasPrefix(res.Type, "image/") {
		return nil, fail("err.scan", "not a picture")
	}
	ext := map[string]string{"image/jpeg": ".jpg", "image/png": ".png", "image/bmp": ".bmp"}[res.Type]
	name := "scan-" + time.Now().Format("2006-01-02-150405") + ext
	return map[string]any{"data": base64.StdEncoding.EncodeToString(res.Data), "type": res.Type, "name": name}, nil
}
