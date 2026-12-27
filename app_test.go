package main

import (
	"bytes"
	"encoding/base64"
	"encoding/json"
	"errors"
	"image"
	"image/jpeg"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
	"testing"
)

func newTestApp(t *testing.T) *App {
	t.Helper()
	dir := t.TempDir()
	app, err := NewApp(filepath.Join(dir, "config"), filepath.Join(dir, "cache"), false)
	if err != nil {
		t.Fatal(err)
	}
	return app
}

func jpegBytes(t *testing.T, w, h int) []byte {
	t.Helper()
	var buf bytes.Buffer
	if err := jpeg.Encode(&buf, image.NewRGBA(image.Rect(0, 0, w, h)), nil); err != nil {
		t.Fatal(err)
	}
	return buf.Bytes()
}

func errKey(err error) string {
	var e apiError
	if errors.As(err, &e) {
		return e.key
	}
	return ""
}

func TestUniquePath(t *testing.T) {
	dir := t.TempDir()
	first := filepath.Join(dir, "card-signed.jpg")
	for _, want := range []string{"card-signed.jpg", "card-signed (2).jpg", "card-signed (3).jpg"} {
		got, err := writeAtomic(first, []byte(want), true)
		if err != nil || filepath.Base(got) != want {
			t.Fatalf("got %q, %v, want %q", got, err, want)
		}
	}
	if path, err := createUnique(first, func(string) error { return os.ErrExist }); path != "" || !errors.Is(err, os.ErrExist) {
		t.Fatalf("name exhaustion: %q, %v", path, err)
	}
	if _, err := createUnique(first, func(string) error { return os.ErrPermission }); !errors.Is(err, os.ErrPermission) {
		t.Fatalf("creation error: %v", err)
	}
}

func TestConcurrentExports(t *testing.T) {
	dir := t.TempDir()
	app := newTestApp(t)
	var wg sync.WaitGroup
	const count = 12
	for i := range count {
		wg.Go(func() {
			if _, err := writeAtomic(filepath.Join(dir, "card.png"), []byte{byte(i)}, true); err != nil {
				t.Error(err)
			}
			if _, err := app.mkdir(filepath.Join(dir, "tiles"), true); err != nil {
				t.Error(err)
			}
		})
	}
	wg.Wait()
	items, err := os.ReadDir(dir)
	if err != nil || len(items) != count*2 {
		t.Fatalf("expected %d files and folders, got %d: %v", count*2, len(items), err)
	}
	seen := map[byte]bool{}
	for _, item := range items {
		if item.IsDir() {
			continue
		}
		info, err := item.Info()
		if err != nil {
			t.Fatal(err)
		}
		if runtime.GOOS != "windows" && info.Mode().Perm()&0o077 != 0 {
			t.Errorf("export permissions: %v", info.Mode())
		}
		data, err := os.ReadFile(filepath.Join(dir, item.Name()))
		if err != nil || len(data) != 1 || seen[data[0]] {
			t.Fatalf("unexpected export %v: %v", data, err)
		}
		seen[data[0]] = true
	}
	if len(seen) != count {
		t.Fatalf("got %d distinct files", len(seen))
	}
}

func TestReadAccess(t *testing.T) {
	app := newTestApp(t)
	root := t.TempDir()
	outside := t.TempDir()
	if _, err := app.Call("lib.addRoot", map[string]any{"path": root}); err != nil {
		t.Fatal(err)
	}
	inside := filepath.Join(root, "sub", "card.jpg")
	other := filepath.Join(outside, "card.jpg")

	if !app.canRead(inside) {
		t.Fatal("a file inside a linked folder must be readable")
	}
	if app.canRead(other) || app.canRead("card.jpg") || app.canRead(root+"2/x.jpg") {
		t.Fatal("files outside the linked folders must not be readable")
	}
	app.allow(other)
	if !app.canRead(other) {
		t.Fatal("a file the user handed over must be readable")
	}

	if _, err := app.Call("lib.list", map[string]any{"dir": outside}); errKey(err) != "err.not_in_library" {
		t.Fatalf("listing outside the library: %v", err)
	}
	if _, err := app.Call("lib.addRoot", map[string]any{"path": "relative"}); errKey(err) != "err.need_absolute" {
		t.Fatalf("relative root: %v", err)
	}
	if _, err := app.Call("lib.addRoot", map[string]any{}); errKey(err) != "err.need_path" {
		t.Fatalf("no path in serve mode: %v", err)
	}
	if _, err := app.Call("nope", nil); errKey(err) != "err.unknown_action" {
		t.Fatalf("unknown action: %v", err)
	}
}

func TestSave(t *testing.T) {
	app := newTestApp(t)
	dir := t.TempDir()
	data := base64.StdEncoding.EncodeToString(jpegBytes(t, 64, 40))
	save := func(extra map[string]any) (map[string]any, error) {
		payload := map[string]any{"data": data, "format": "jpg"}
		for k, v := range extra {
			payload[k] = v
		}
		out, err := app.Call("file.save", payload)
		if err != nil {
			return nil, err
		}
		raw, _ := json.Marshal(out)
		var m map[string]any
		_ = json.Unmarshal(raw, &m)
		return m, nil
	}

	got, err := save(map[string]any{"path": filepath.Join(dir, "card-signed"), "unique": true})
	if err != nil {
		t.Fatal(err)
	}
	if got["path"] != filepath.Join(dir, "card-signed.jpg") {
		t.Fatalf("extension not added: %v", got["path"])
	}
	got, _ = save(map[string]any{"path": filepath.Join(dir, "card-signed.jpg"), "unique": true})
	if got["path"] != filepath.Join(dir, "card-signed (2).jpg") {
		t.Fatalf("existing file not kept: %v", got["path"])
	}
	if !app.canRead(filepath.Join(dir, "card-signed (2).jpg")) {
		t.Fatal("a saved file must be readable by the page")
	}

	got, err = save(map[string]any{"path": filepath.Join(dir, "card.pdf"), "format": "pdf", "pdfPage": "a4-card"})
	if err != nil {
		t.Fatal(err)
	}
	pdf, _ := os.ReadFile(got["path"].(string))
	if !bytes.HasPrefix(pdf, []byte("%PDF-")) {
		t.Fatal("not a PDF")
	}

	if _, err := save(map[string]any{}); errKey(err) != "err.need_path" {
		t.Fatalf("no path in serve mode: %v", err)
	}
	if _, err := save(map[string]any{"path": "x.jpg"}); errKey(err) != "err.need_absolute" {
		t.Fatalf("relative path: %v", err)
	}
	if _, err := save(map[string]any{"path": filepath.Join(dir, "x"), "format": "exe"}); errKey(err) != "err.bad_request" {
		t.Fatalf("bad format: %v", err)
	}
	leftovers, _ := filepath.Glob(filepath.Join(dir, ".pixmark-*"))
	if len(leftovers) != 0 {
		t.Fatalf("temporary files left: %v", leftovers)
	}
}

func TestAssetHandler(t *testing.T) {
	app := newTestApp(t)
	handler, err := newAssetHandler(app, files)
	if err != nil {
		t.Fatal(err)
	}
	dir := t.TempDir()
	photo := filepath.Join(dir, "card.jpg")
	_ = os.WriteFile(photo, jpegBytes(t, 300, 200), 0o600)
	notes := filepath.Join(dir, "notes.txt")
	_ = os.WriteFile(notes, []byte("secret"), 0o600)

	get := func(target string) *httptest.ResponseRecorder {
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, target, nil))
		return rec
	}

	page := get("/")
	if page.Code != 200 || !strings.Contains(page.Body.String(), "window.BOOT") {
		t.Fatalf("page: %d", page.Code)
	}
	if get("/assets/js/main.js").Code != 200 {
		t.Fatal("assets not served")
	}

	file := "/file?path=" + url.QueryEscape(photo)
	if code := get(file).Code; code != http.StatusForbidden {
		t.Fatalf("an image outside the library was served: %d", code)
	}
	if code := get("/file?path=" + url.QueryEscape(notes)).Code; code != http.StatusUnsupportedMediaType {
		t.Fatalf("a text file: %d", code)
	}
	app.allow(photo)
	rec := get(file)
	if rec.Code != 200 || rec.Header().Get("Content-Security-Policy") == "" || rec.Header().Get("X-Content-Type-Options") != "nosniff" {
		t.Fatalf("allowed image: %d %v", rec.Code, rec.Header())
	}
	thumb := get("/thumb?s=64&path=" + url.QueryEscape(photo))
	if thumb.Code != 200 || thumb.Header().Get("Cache-Control") != "no-store" || thumb.Header().Get("Content-Type") != "image/jpeg" {
		t.Fatalf("thumbnail: %d", thumb.Code)
	}
}

func TestServeGuard(t *testing.T) {
	app := newTestApp(t)
	handler, err := newAssetHandler(app, files)
	if err != nil {
		t.Fatal(err)
	}
	const token = "0123456789abcdef"
	const host = "127.0.0.1:8765"
	h := guard(host, token, app, handler)
	do := func(method, target, host string, cookie bool, body string) *httptest.ResponseRecorder {
		req := httptest.NewRequest(method, target, strings.NewReader(body))
		req.Host = host
		if method == http.MethodPost {
			req.Header.Set("Origin", "http://"+host)
			req.Header.Set("Content-Type", "application/json; charset=utf-8")
		}
		if cookie {
			req.AddCookie(&http.Cookie{Name: tokenCookie + "8765", Value: token})
		}
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, req)
		return rec
	}

	if code := do("GET", "/", "evil.example:8765", true, "").Code; code != http.StatusForbidden {
		t.Fatalf("foreign Host header: %d", code)
	}
	if code := do("GET", "/", host, false, "").Code; code != http.StatusForbidden {
		t.Fatalf("no token: %d", code)
	}
	if code := do("GET", "/?t=wrong", host, false, "").Code; code != http.StatusForbidden {
		t.Fatalf("wrong token: %d", code)
	}
	login := do("GET", "/?t="+token, host, false, "")
	if login.Code != http.StatusSeeOther || !strings.Contains(login.Header().Get("Set-Cookie"), "SameSite=Strict") {
		t.Fatalf("login: %d %q", login.Code, login.Header().Get("Set-Cookie"))
	}
	if code := do("GET", "/", "localhost:8765", true, "").Code; code != 200 {
		t.Fatalf("page with cookie: %d", code)
	}
	if code := do("GET", "/api/call", host, true, "").Code; code != http.StatusMethodNotAllowed {
		t.Fatalf("GET api: %d", code)
	}
	for _, tc := range []struct {
		origin, media string
		want          int
	}{
		{"http://127.0.0.1:8766", "application/json", http.StatusForbidden},
		{"null", "application/json", http.StatusForbidden},
		{"", "application/json", http.StatusForbidden},
		{"http://" + host, "text/plain", http.StatusUnsupportedMediaType},
	} {
		req := httptest.NewRequest(http.MethodPost, "http://"+host+"/api/call", strings.NewReader(`{"action":"app.state"}`))
		req.AddCookie(login.Result().Cookies()[0])
		req.Header.Set("Origin", tc.origin)
		req.Header.Set("Content-Type", tc.media)
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, req)
		if rec.Code != tc.want {
			t.Errorf("origin %q, media %q: got %d, want %d", tc.origin, tc.media, rec.Code, tc.want)
		}
	}
	rec := do("POST", "/api/call", host, true, `{"action":"app.state"}`)
	var reply struct {
		Data  map[string]any `json:"data"`
		Error string         `json:"error"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &reply); err != nil || reply.Data["mode"] != "serve" {
		t.Fatalf("app.state: %s", rec.Body.String())
	}
	rec = do("POST", "/api/call", host, true, `{"action":"lib.list","payload":{"dir":"/"}}`)
	_ = json.Unmarshal(rec.Body.Bytes(), &reply)
	if reply.Error != "err.not_in_library" {
		t.Fatalf("error reply: %s", rec.Body.String())
	}
}

func TestGoogleFontNames(t *testing.T) {
	for _, ok := range []string{"Sarabun", "Noto Sans Thai", "IBM Plex Sans Thai Looped"} {
		if !fontFamilyRe.MatchString(ok) {
			t.Errorf("refused %q", ok)
		}
	}
	for _, bad := range []string{"", "a", "../etc", "Noto;Sans", "Prompt:wght@900", "Sarabun&x=1", strings.Repeat("A", 61)} {
		if fontFamilyRe.MatchString(bad) {
			t.Errorf("accepted %q", bad)
		}
	}
	if got := fontSlug(" Noto Sans Thai "); got != "noto-sans-thai" {
		t.Fatalf("slug %q", got)
	}
	app := newTestApp(t)
	if _, err := app.googleFont("../x"); errKey(err) != "err.bad_request" {
		t.Fatalf("bad family not refused: %v", err)
	}
}

func TestServeFont(t *testing.T) {
	app := newTestApp(t)
	dir := filepath.Join(app.fontsDir(), "sarabun")
	if err := os.MkdirAll(dir, 0o755); err != nil {
		t.Fatal(err)
	}
	_ = os.WriteFile(filepath.Join(dir, "0.woff2"), []byte("wOF2"), 0o644)
	get := func(p string) *httptest.ResponseRecorder {
		rec := httptest.NewRecorder()
		app.serveFont(rec, httptest.NewRequest(http.MethodGet, p, nil))
		return rec
	}
	if rec := get("/gfont/sarabun/0.woff2"); rec.Code != http.StatusOK || rec.Body.String() != "wOF2" || rec.Header().Get("Content-Type") != "font/woff2" {
		t.Fatalf("font not served: %d %q", rec.Code, rec.Body.String())
	}
	for _, p := range []string{"/gfont/sarabun/faces.json", "/gfont/../sarabun/0.woff2", "/gfont/Sarabun/0.woff2", "/gfont/sarabun/x/0.woff2", "/gfont/sarabun/1.woff2"} {
		if rec := get(p); rec.Code != http.StatusNotFound {
			t.Errorf("%s: %d", p, rec.Code)
		}
	}
}

func TestThumbnailBudget(t *testing.T) {
	app := newTestApp(t)
	if app.store.Settings().CacheMiB != 256 {
		t.Fatal("wrong default")
	}
	if _, err := app.Call("lib.cacheLimit", map[string]any{"mib": -1}); errKey(err) != "err.bad_request" {
		t.Fatal("accepted invalid limit")
	}
	if _, err := app.Call("lib.cacheLimit", map[string]any{"mib": 64}); err != nil {
		t.Fatal(err)
	}
	again, err := NewApp(app.store.Dir, app.thumbs.Dir, false)
	if err != nil {
		t.Fatal(err)
	}
	stats, err := again.Call("lib.cache", nil)
	if err != nil {
		t.Fatal(err)
	}
	data, _ := json.Marshal(stats)
	if !bytes.Contains(data, []byte(`"limitMiB":64`)) {
		t.Fatalf("cache limit not persisted: %s", data)
	}
}
