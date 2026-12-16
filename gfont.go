package main

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"
)

// Google Fonts for text layers. A family is downloaded once (only its name
// goes to Google) and kept in the cache folder, so it works offline after
// that and the page never loads anything from outside the app.

var (
	fontFamilyRe = regexp.MustCompile(`^[A-Za-z0-9 ]{2,60}$`)
	fontFaceRe   = regexp.MustCompile(`(?s)@font-face\s*\{(.*?)\}`)
	fontPropRe   = regexp.MustCompile(`(?s)([a-z-]+)\s*:\s*([^;]+);`)
	fontURLRe    = regexp.MustCompile(`url\((https://fonts\.gstatic\.com/[^)\s]+)\)`)
	fontFileRe   = regexp.MustCompile(`^[0-9]{1,4}\.woff2$`)
	fontMu       sync.Mutex
)

// fontFace is one file of a family, as the page needs it for a FontFace.
type fontFace struct {
	File   string `json:"file"`
	Weight string `json:"weight"`
	Style  string `json:"style"`
	Range  string `json:"range,omitempty"`
}

func (a *App) fontsDir() string { return filepath.Join(filepath.Dir(a.thumbs.Dir), "fonts") }

func fontSlug(family string) string {
	return strings.ToLower(strings.ReplaceAll(strings.TrimSpace(family), " ", "-"))
}

// googleFont returns the faces of a family, downloading it the first time.
func (a *App) googleFont(family string) (any, error) {
	family = strings.TrimSpace(family)
	if !fontFamilyRe.MatchString(family) {
		return nil, fail("err.bad_request")
	}
	fontMu.Lock()
	defer fontMu.Unlock()
	slug := fontSlug(family)
	dir := filepath.Join(a.fontsDir(), slug)
	index := filepath.Join(dir, "faces.json")
	if data, err := os.ReadFile(index); err == nil {
		var faces []fontFace
		if json.Unmarshal(data, &faces) == nil && len(faces) > 0 {
			return fontReply(slug, faces), nil
		}
	}
	ctx, cancel := context.WithTimeout(context.Background(), 60*time.Second)
	defer cancel()
	css, err := fetchFontCSS(ctx, family, "wght@400;700")
	if err != nil {
		// Some families have one weight only.
		css, err = fetchFontCSS(ctx, family, "")
	}
	if err != nil {
		return nil, fail("err.download", err.Error())
	}
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return nil, fail("err.save", err.Error())
	}
	var faces []fontFace
	for i, m := range fontFaceRe.FindAllStringSubmatch(css, -1) {
		props := map[string]string{}
		for _, p := range fontPropRe.FindAllStringSubmatch(m[1], -1) {
			props[p[1]] = strings.TrimSpace(p[2])
		}
		u := fontURLRe.FindStringSubmatch(props["src"])
		if u == nil {
			continue
		}
		data, err := download(ctx, u[1], 8<<20)
		if err != nil {
			return nil, fail("err.download", err.Error())
		}
		file := strconv.Itoa(i) + ".woff2"
		if err := os.WriteFile(filepath.Join(dir, file), data, 0o644); err != nil {
			return nil, fail("err.save", err.Error())
		}
		faces = append(faces, fontFace{
			File:   file,
			Weight: props["font-weight"],
			Style:  props["font-style"],
			Range:  props["unicode-range"],
		})
	}
	if len(faces) == 0 {
		return nil, fail("err.download", "no font files")
	}
	data, _ := json.Marshal(faces)
	if err := os.WriteFile(index, data, 0o644); err != nil {
		return nil, fail("err.save", err.Error())
	}
	return fontReply(slug, faces), nil
}

func fontReply(slug string, faces []fontFace) []map[string]string {
	out := make([]map[string]string, 0, len(faces))
	for _, f := range faces {
		out = append(out, map[string]string{
			"url":    "/gfont/" + slug + "/" + f.File,
			"weight": f.Weight,
			"style":  f.Style,
			"range":  f.Range,
		})
	}
	return out
}

func fetchFontCSS(ctx context.Context, family, axis string) (string, error) {
	q := url.QueryEscape(family)
	if axis != "" {
		q += ":" + axis
	}
	data, err := download(ctx, "https://fonts.googleapis.com/css2?family="+q+"&display=swap", 1<<20)
	return string(data), err
}

func download(ctx context.Context, address string, limit int64) ([]byte, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, address, nil)
	if err != nil {
		return nil, err
	}
	// Google sends WOFF2 only to browsers it knows; this one is ordinary.
	req.Header.Set("User-Agent", "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36")
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		return nil, err
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusOK {
		return nil, &httpError{res.Status}
	}
	return io.ReadAll(io.LimitReader(res.Body, limit))
}

type httpError struct{ status string }

func (e *httpError) Error() string { return e.status }

// serveFont answers /gfont/<family>/<n>.woff2 from the cache folder.
func (a *App) serveFont(w http.ResponseWriter, r *http.Request) {
	parts := strings.Split(strings.TrimPrefix(r.URL.Path, "/gfont/"), "/")
	if len(parts) != 2 || !regexp.MustCompile(`^[a-z0-9-]{2,60}$`).MatchString(parts[0]) || !fontFileRe.MatchString(parts[1]) {
		http.NotFound(w, r)
		return
	}
	data, err := os.ReadFile(filepath.Join(a.fontsDir(), parts[0], parts[1]))
	if err != nil {
		http.NotFound(w, r)
		return
	}
	w.Header().Set("Content-Type", "font/woff2")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Header().Set("Cache-Control", "private, max-age=86400")
	_, _ = w.Write(data)
}
