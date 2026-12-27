package main

import (
	"bytes"
	"encoding/base64"
	"encoding/json"
	"image"
	"image/png"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"testing"

	"github.com/goragodwiriya/pixmark/internal/library"
)

func pngBytes(t *testing.T, w, h int) []byte {
	t.Helper()
	var buf bytes.Buffer
	if err := png.Encode(&buf, image.NewNRGBA(image.Rect(0, 0, w, h))); err != nil {
		t.Fatal(err)
	}
	return buf.Bytes()
}

func TestProject(t *testing.T) {
	app := newTestApp(t)
	dir := t.TempDir()
	photo := filepath.Join(dir, "photo.jpg")
	original := jpegBytes(t, 30, 20)
	if err := os.WriteFile(photo, original, 0o600); err != nil {
		t.Fatal(err)
	}
	b64 := base64.StdEncoding.EncodeToString
	file := filepath.Join(dir, "การ์ด.pixmark")
	payload := func(path string) map[string]any {
		return map[string]any{
			"document": map[string]any{"format": "pixmark", "version": 1, "layers": []any{}},
			"images": []any{
				map[string]any{"name": "images/0.png", "data": b64(pngBytes(t, 8, 8))},
				map[string]any{"name": "images/1.jpg", "path": photo},
			},
			"preview": b64(pngBytes(t, 200, 100)),
			"path":    path,
		}
	}

	// A picture is copied in only when the page may read it.
	if _, err := app.Call("project.save", payload(file)); errKey(err) != "err.not_allowed" {
		t.Fatalf("a file the user did not hand over was read: %v", err)
	}
	app.allow(photo)
	for range 2 { // saving again replaces the file
		out, err := app.Call("project.save", payload(file))
		if err != nil {
			t.Fatal(err)
		}
		if e := out.(library.Entry); e.Path != file {
			t.Fatalf("saved as %q", e.Path)
		}
	}
	if recent := app.store.Settings().Recent; len(recent) != 1 || recent[0] != file {
		t.Fatalf("recent files: %v", recent)
	}

	out, err := app.Call("project.open", map[string]any{"path": file})
	if err != nil {
		t.Fatal(err)
	}
	raw, _ := json.Marshal(out)
	var got struct {
		Document struct{ Format string }
		Images   []struct{ Name, Type, Data string }
	}
	if err := json.Unmarshal(raw, &got); err != nil {
		t.Fatal(err)
	}
	if got.Document.Format != "pixmark" || len(got.Images) != 2 || got.Images[1].Type != "image/jpeg" || got.Images[1].Data != b64(original) {
		t.Fatalf("not what was saved: %s", raw)
	}

	// Typed without the extension: added, and an existing file is kept.
	out, err = app.Call("project.save", payload(filepath.Join(dir, "การ์ด")))
	if err != nil || out.(library.Entry).Name != "การ์ด (2).pixmark" {
		t.Fatalf("%v, %v", out, err)
	}
	// Without a window, "ask" hands the file to the browser; its bytes open too.
	p := payload("")
	p["ask"] = true
	out, err = app.Call("project.save", p)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := app.Call("project.open", map[string]any{"data": out.(map[string]any)["data"]}); err != nil {
		t.Fatal(err)
	}

	for name, c := range map[string]struct {
		action  string
		payload map[string]any
		want    string
	}{
		"relative path":   {"project.save", payload("card.pixmark"), "err.need_absolute"},
		"no path":         {"project.save", payload(""), "err.need_path"},
		"no document":     {"project.save", map[string]any{"path": file}, "err.save"},
		"not opened":      {"project.open", map[string]any{"path": filepath.Join(t.TempDir(), "x.pixmark")}, "err.not_allowed"},
		"a picture":       {"project.open", map[string]any{"path": photo}, "err.not_allowed"},
		"damaged":         {"project.open", map[string]any{"data": b64([]byte("junk"))}, "err.project"},
		"not even a file": {"project.open", map[string]any{}, "err.bad_request"},
	} {
		if _, err := app.Call(c.action, c.payload); errKey(err) != c.want {
			t.Errorf("%s: %v, want %s", name, err, c.want)
		}
	}
	if data, _ := os.ReadFile(file); len(data) == 0 {
		t.Fatal("a failed save must leave the file alone")
	}

	// In the library: listed, with a thumbnail of its preview, but its bytes
	// are never served as a picture.
	entries, err := library.List(dir)
	if err != nil || len(entries) != 3 {
		t.Fatalf("%v, %v", entries, err)
	}
	handler, err := newAssetHandler(app, files)
	if err != nil {
		t.Fatal(err)
	}
	get := func(route string) *httptest.ResponseRecorder {
		w := httptest.NewRecorder()
		handler.ServeHTTP(w, httptest.NewRequest(http.MethodGet, route+"?s=64&path="+url.QueryEscape(file), nil))
		return w
	}
	w := get("/thumb")
	if cfg, err := png.DecodeConfig(w.Body); err != nil || cfg.Width != 64 || cfg.Height != 32 {
		t.Fatalf("thumbnail: %d, %+v, %v", w.Code, cfg, err)
	}
	if w := get("/file"); w.Code != http.StatusUnsupportedMediaType {
		t.Fatalf("/file: %d", w.Code)
	}
}

func TestLaunchWithProject(t *testing.T) {
	file := filepath.Join(t.TempDir(), "card.pixmark")
	if err := os.WriteFile(file, []byte("x"), 0o600); err != nil {
		t.Fatal(err)
	}
	if l, err := parseLaunch([]string{file}, ""); err != nil || l.file != file {
		t.Fatalf("%+v, %v", l, err)
	}
}
