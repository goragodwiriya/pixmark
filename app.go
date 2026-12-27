package main

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	goruntime "runtime"
	"strings"
	"sync"
	"time"

	"github.com/fsnotify/fsnotify"
	"github.com/wailsapp/wails/v2/pkg/runtime"

	"github.com/goragodwiriya/pixmark/internal/clip"
	"github.com/goragodwiriya/pixmark/internal/config"
	"github.com/goragodwiriya/pixmark/internal/encode"
	"github.com/goragodwiriya/pixmark/internal/library"
)

// App is the one object the page talks to: every request is
// Call(action, payload), answered with JSON-friendly data or an error whose
// text is a key of frontend/lang (the page translates it).
type App struct {
	ctx    context.Context
	gui    bool // false in --serve mode: no window, no dialogs, no events
	store  *config.Store
	thumbs *library.Thumbs

	mu      sync.Mutex
	allowed map[string]bool // files the user opened, dropped or picked
	pending string          // a file to open, from the command line
	dirty   bool            // the page has unsaved changes

	watchMu  sync.Mutex
	watcher  *fsnotify.Watcher
	watched  string
	debounce *time.Timer
}

// apiError is an error the page shows through its translations.
type apiError struct{ key, detail string }

func (e apiError) Error() string {
	if e.detail != "" {
		return e.key + ": " + e.detail
	}
	return e.key
}

func fail(key string, detail ...string) error {
	return apiError{key: key, detail: strings.Join(detail, " ")}
}

// NewApp opens the config and the thumbnail cache.
func NewApp(configDir, cacheDir string, gui bool) (*App, error) {
	store, err := config.Open(configDir)
	if err != nil {
		return nil, err
	}
	thumbs, err := library.NewThumbs(cacheDir, config.AppName)
	if err != nil {
		return nil, err
	}
	a := &App{store: store, thumbs: thumbs, gui: gui, allowed: map[string]bool{}}
	s := store.Settings()
	_, _ = thumbs.Maintain(s.CacheMiB, false)
	for _, p := range append(append([]string{}, s.Favorites...), s.Recent...) {
		a.allow(p)
	}
	for p := range s.Tags {
		a.allow(p)
	}
	for _, t := range store.Templates() {
		for _, p := range t.ImagePaths() {
			a.allow(p)
		}
	}
	return a, nil
}

func (a *App) startup(ctx context.Context) {
	a.mu.Lock()
	a.ctx = ctx
	a.mu.Unlock()
}

func (a *App) shutdown(context.Context) {
	a.watchMu.Lock()
	if a.watcher != nil {
		a.watcher.Close()
	}
	a.watchMu.Unlock()
}

// beforeClose asks before throwing away unsaved work.
func (a *App) beforeClose(ctx context.Context) bool {
	a.mu.Lock()
	dirty := a.dirty
	a.mu.Unlock()
	if !dirty {
		return false
	}
	th := a.store.Settings().Language != "en"
	title, msg, quit, stay := "Unsaved changes", "The picture has changes that are not saved. Quit anyway?", "Quit", "Cancel"
	if th {
		title, msg, quit, stay = "ยังไม่ได้บันทึก", "รูปที่แก้ไขยังไม่ได้บันทึก ต้องการปิดโปรแกรมหรือไม่", "ปิดโปรแกรม", "ยกเลิก"
	}
	answer, err := runtime.MessageDialog(ctx, runtime.MessageDialogOptions{
		Type: runtime.QuestionDialog, Title: title, Message: msg,
		Buttons: []string{quit, stay}, DefaultButton: stay, CancelButton: stay,
	})
	return err == nil && answer != quit && answer != "Yes"
}

// activate brings the window forward, opening a file passed by a second launch.
func (a *App) activate(file string) {
	a.mu.Lock()
	if file != "" {
		a.pending = file
		a.allowed[clean(file)] = true
	}
	ctx := a.ctx
	a.mu.Unlock()
	if ctx != nil {
		runtime.WindowUnminimise(ctx)
		runtime.WindowShow(ctx)
		if file != "" {
			runtime.EventsEmit(ctx, "open-file")
		}
	}
}

func (a *App) emit(name string, data ...any) {
	a.mu.Lock()
	ctx := a.ctx
	a.mu.Unlock()
	if ctx != nil && a.gui {
		runtime.EventsEmit(ctx, name, data...)
	}
}

// ── access ──────────────────────────────────────────────────────────────────

func clean(path string) string {
	path = filepath.Clean(path)
	if os.PathSeparator == '\\' {
		return strings.ToLower(path)
	}
	return path
}

func (a *App) allow(path string) {
	if path == "" {
		return
	}
	a.mu.Lock()
	a.allowed[clean(path)] = true
	a.mu.Unlock()
}

// canRead: the page may only read images inside a linked folder or ones the
// user handed over themselves (opened, dropped, picked, starred, stamped).
func (a *App) canRead(path string) bool {
	if path == "" || !filepath.IsAbs(path) {
		return false
	}
	a.mu.Lock()
	ok := a.allowed[clean(path)]
	a.mu.Unlock()
	if ok {
		return true
	}
	return a.inRoots(path)
}

func (a *App) inRoots(path string) bool {
	for _, r := range a.store.Settings().Roots {
		if library.Within(r.Path, path) {
			return true
		}
	}
	return false
}

// ── dispatcher ──────────────────────────────────────────────────────────────

// Call is the single method bound to the page.
func (a *App) Call(action string, payload map[string]any) (any, error) {
	p := args(payload)
	switch action {
	case "app.state":
		return a.appState(), nil
	case "app.theme":
		theme := p.str("theme")
		return true, a.store.Update(func(s *config.Settings) { s.Theme = theme })
	case "app.language":
		code := p.str("code")
		if code != "th" && code != "en" {
			return nil, fail("err.bad_request")
		}
		return true, a.store.Update(func(s *config.Settings) { s.Language = code })
	case "app.dirty":
		a.mu.Lock()
		a.dirty = p.bool("dirty")
		a.mu.Unlock()
		return true, nil
	case "app.takeOpen":
		a.mu.Lock()
		file := a.pending
		a.pending = ""
		a.mu.Unlock()
		return file, nil
	case "app.openConfig":
		return true, reveal(a.store.Dir, true)
	case "app.openPlugins":
		if err := os.MkdirAll(a.pluginsDir(), 0o755); err != nil {
			return nil, fail("err.save", err.Error())
		}
		return true, reveal(a.pluginsDir(), true)
	case "app.exportPrefs":
		var e config.Export
		raw, _ := json.Marshal(payload["export"])
		if err := json.Unmarshal(raw, &e); err != nil {
			return nil, fail("err.bad_request")
		}
		return true, a.store.Update(func(s *config.Settings) { s.Export = e })

	case "lib.cache":
		return a.thumbs.Maintain(0, false)
	case "lib.clearCache":
		return a.thumbs.Maintain(0, true)
	case "lib.cacheLimit":
		limit := p.int("mib")
		if !config.ValidCacheLimit(limit) {
			return nil, fail("err.bad_request")
		}
		if err := a.store.Update(func(s *config.Settings) { s.CacheMiB = limit }); err != nil {
			return nil, fail("err.save", err.Error())
		}
		return a.thumbs.Maintain(limit, false)
	case "lib.addRoot":
		return a.addRoot(p.str("path"))
	case "lib.removeRoot":
		if err := a.store.RemoveRoot(p.str("id")); err != nil {
			return nil, err
		}
		return a.store.Settings().Roots, nil
	case "lib.renameRoot":
		if err := a.store.RenameRoot(p.str("id"), p.str("name")); err != nil {
			return nil, err
		}
		return a.store.Settings().Roots, nil
	case "lib.list":
		return a.list(p.str("dir"))
	case "lib.watch":
		return true, a.watch(p.str("dir"))
	case "lib.files":
		return a.files(p.strings("paths")), nil
	case "lib.favorite":
		path := p.str("path")
		a.allow(path)
		if err := a.store.SetFavorite(path, p.bool("on")); err != nil {
			return nil, err
		}
		return a.store.Settings().Favorites, nil
	case "lib.setTags":
		path := p.str("path")
		a.allow(path)
		if err := a.store.SetTags(path, p.strings("tags")); err != nil {
			return nil, err
		}
		return a.store.Settings().Tags, nil
	case "lib.renameTag":
		to := config.CleanTags([]string{p.str("to")})
		if len(to) == 0 {
			return nil, fail("err.bad_request")
		}
		if err := a.store.RenameTag(p.str("from"), to[0]); err != nil {
			return nil, err
		}
		return a.store.Settings().Tags, nil
	case "lib.deleteTag":
		if err := a.store.DeleteTag(p.str("tag")); err != nil {
			return nil, err
		}
		return a.store.Settings().Tags, nil
	case "lib.clearRecent":
		if err := a.store.ClearRecent(); err != nil {
			return nil, fail("err.save", err.Error())
		}
		return a.store.Settings().Recent, nil
	case "lib.forgetRecent":
		if err := a.store.RemoveRecent(p.strings("paths")); err != nil {
			return nil, err
		}
		return a.store.Settings().Recent, nil
	case "lib.reveal":
		return true, reveal(p.str("path"), false)

	case "file.pick":
		return a.pickFiles(p.str("title"), p.bool("multiple"))
	case "file.allow":
		paths := p.strings("paths")
		out := []library.Entry{}
		for _, path := range paths {
			if !filepath.IsAbs(path) || !library.IsImage(path) {
				continue
			}
			if e, err := library.Stat(path); err == nil && !e.Dir {
				a.allow(path)
				out = append(out, e)
			}
		}
		return out, nil
	case "file.opened":
		path := p.str("path")
		if !a.canRead(path) {
			return nil, fail("err.not_allowed")
		}
		e, err := library.Stat(path)
		if err != nil {
			return nil, fail("err.missing", path)
		}
		_ = a.store.AddRecent(path)
		return e, nil
	case "file.save":
		return a.save(p)
	case "clip.copy":
		data, err := base64.StdEncoding.DecodeString(p.str("data"))
		if err != nil {
			return nil, fail("err.bad_request")
		}
		if err := clip.CopyPNG(data, a.gui); err != nil {
			return nil, fail("err.clipboard", err.Error())
		}
		return true, nil
	case "clip.read":
		return a.readClipboard()

	case "file.mkdir":
		return a.mkdir(p.str("path"), p.bool("unique"))
	case "file.size":
		return a.encodedSize(p)
	case "file.encode":
		return a.encodeOnly(p)
	case "dlg.folder":
		return a.pickFolder(p.str("title"), p.str("dir"))
	case "lib.exif":
		path := p.str("path")
		if !a.canRead(path) {
			return nil, fail("err.not_allowed")
		}
		meta, ok, err := library.ReadMeta(path)
		if err != nil {
			return nil, fail("err.missing", path)
		}
		return map[string]any{"found": ok, "meta": meta}, nil
	case "net.fetch":
		return fetchImage(p.str("url"))
	case "scan.list":
		return scanList()
	case "scan.probe":
		return scanProbe(p.str("addr"))
	case "scan.run":
		return scanRun(p)
	case "app.plugins":
		return a.plugins(), nil
	case "font.google":
		return a.googleFont(p.str("family"))
	case "app.openLink":
		return nil, a.openLink(p.str("url"))

	case "ai.or.status":
		return a.orStatus(), nil
	case "ai.or.save":
		return a.orSave(p)
	case "ai.or.check":
		return a.orCheck()
	case "ai.or.models":
		return a.orModels(p.str("kind"))
	case "ai.or.image":
		return a.orImage(p)
	case "ai.or.text":
		return a.orText(p)

	case "tpl.list":
		return a.store.Templates(), nil
	case "tpl.save":
		var t config.Template
		raw, _ := json.Marshal(payload["template"])
		if err := json.Unmarshal(raw, &t); err != nil {
			return nil, fail("err.bad_request")
		}
		saved, err := a.store.SaveTemplate(t)
		if err != nil {
			return nil, fail("err.template", err.Error())
		}
		for _, path := range saved.ImagePaths() {
			a.allow(path)
		}
		return saved, nil
	case "tpl.delete":
		return true, a.store.DeleteTemplate(p.str("id"))
	}
	return nil, fail("err.unknown_action", action)
}

func (a *App) appState() map[string]any {
	s := a.store.Settings()
	home, _ := os.UserHomeDir()
	mode := "desktop"
	if !a.gui {
		mode = "serve"
	}
	return map[string]any{
		"version":   Version,
		"mode":      mode,
		"os":        goruntime.GOOS,
		"sep":       string(os.PathSeparator),
		"home":      home,
		"configDir": a.store.Dir,
		"cacheDir":  a.thumbs.Dir,
		"settings":  s,
		"templates": a.store.Templates(),
	}
}

// ── library ─────────────────────────────────────────────────────────────────

func (a *App) addRoot(path string) (any, error) {
	if path == "" {
		if !a.gui {
			return nil, fail("err.need_path")
		}
		dir, err := runtime.OpenDirectoryDialog(a.ctx, runtime.OpenDialogOptions{CanCreateDirectories: true})
		if err != nil || dir == "" {
			return map[string]any{"cancelled": true}, err
		}
		path = dir
	}
	if !filepath.IsAbs(path) {
		return nil, fail("err.need_absolute")
	}
	info, err := os.Stat(path)
	if err != nil || !info.IsDir() {
		return nil, fail("err.not_folder", path)
	}
	root, err := a.store.AddRoot(path, "")
	if err != nil {
		return nil, err
	}
	return map[string]any{"root": root, "roots": a.store.Settings().Roots}, nil
}

func (a *App) list(dir string) (any, error) {
	if !filepath.IsAbs(dir) || !a.inRoots(dir) {
		return nil, fail("err.not_in_library")
	}
	entries, err := library.List(dir)
	if err != nil {
		return nil, fail("err.read_folder", err.Error())
	}
	return map[string]any{"dir": filepath.Clean(dir), "entries": entries}, nil
}

// files describes favourites and recent files; missing ones are flagged so
// the page can offer to forget them.
func (a *App) files(paths []string) []map[string]any {
	out := make([]map[string]any, 0, len(paths))
	for _, path := range paths {
		e, err := library.Stat(path)
		item := map[string]any{"path": path, "name": filepath.Base(path)}
		if err != nil || e.Dir {
			item["missing"] = true
		} else {
			item["size"], item["mod"] = e.Size, e.Mod
			a.allow(path)
		}
		out = append(out, item)
	}
	return out
}

// watch follows one folder (the one on screen) and tells the page when its
// files change, so the library never shows a stale list.
func (a *App) watch(dir string) error {
	if !a.gui {
		return nil
	}
	a.watchMu.Lock()
	defer a.watchMu.Unlock()
	if a.watcher == nil {
		w, err := fsnotify.NewWatcher()
		if err != nil {
			return err
		}
		a.watcher = w
		go a.watchLoop(w)
	}
	if a.watched != "" {
		_ = a.watcher.Remove(a.watched)
		a.watched = ""
	}
	if dir == "" || !a.inRoots(dir) {
		return nil
	}
	if err := a.watcher.Add(dir); err != nil {
		return err
	}
	a.watched = dir
	return nil
}

func (a *App) watchLoop(w *fsnotify.Watcher) {
	for {
		select {
		case ev, ok := <-w.Events:
			if !ok {
				return
			}
			if ev.Op == fsnotify.Chmod {
				continue
			}
			dir := filepath.Dir(ev.Name)
			a.watchMu.Lock()
			if a.debounce != nil {
				a.debounce.Stop()
			}
			a.debounce = time.AfterFunc(350*time.Millisecond, func() { a.emit("library:changed", dir) })
			a.watchMu.Unlock()
		case _, ok := <-w.Errors:
			if !ok {
				return
			}
		}
	}
}

func (a *App) pickFiles(title string, multiple bool) (any, error) {
	if !a.gui {
		return nil, fail("err.need_path")
	}
	opts := runtime.OpenDialogOptions{
		Title: title,
		Filters: []runtime.FileFilter{{
			DisplayName: "Images (*.jpg, *.png, *.webp, *.avif, *.gif, *.bmp)",
			Pattern:     "*.jpg;*.jpeg;*.png;*.webp;*.avif;*.gif;*.bmp;*.JPG;*.JPEG;*.PNG;*.WEBP;*.AVIF",
		}},
	}
	var files []string
	if multiple {
		var err error
		if files, err = runtime.OpenMultipleFilesDialog(a.ctx, opts); err != nil {
			return nil, err
		}
	} else {
		file, err := runtime.OpenFileDialog(a.ctx, opts)
		if err != nil {
			return nil, err
		}
		if file != "" {
			files = []string{file}
		}
	}
	out := []string{}
	for _, f := range files {
		if library.IsImage(f) {
			a.allow(f)
			out = append(out, f)
		}
	}
	return out, nil
}

// ── saving ──────────────────────────────────────────────────────────────────

var extensions = map[string]string{"jpg": ".jpg", "png": ".png", "pdf": ".pdf", "webp": ".webp", "avif": ".avif"}

// readClipboard returns the picture on the clipboard (base64 PNG) or, when
// image files were copied in a file manager, their paths - which the user
// handed over, so the page may read them.
func (a *App) readClipboard() (any, error) {
	c, err := clip.Read(a.gui)
	if err != nil {
		return nil, fail("err.clipboard_read", err.Error())
	}
	if len(c.PNG) > 0 {
		return map[string]any{"png": base64.StdEncoding.EncodeToString(c.PNG)}, nil
	}
	paths := []string{}
	for _, path := range c.Paths {
		if e, err := library.Stat(path); err == nil && !e.Dir && library.IsImage(path) {
			a.allow(path)
			paths = append(paths, path)
		}
	}
	return map[string]any{"paths": paths}, nil
}

// save writes a finished picture. With ask (or no path) a save dialog opens
// in the folder of the suggested path; otherwise the file goes exactly there,
// with " (2)", " (3)"... added when unique is set and the name is taken.
func (a *App) save(p args) (any, error) {
	format := p.str("format")
	ext, ok := extensions[format]
	if !ok {
		return nil, fail("err.bad_request")
	}
	data, err := base64.StdEncoding.DecodeString(p.str("data"))
	if err != nil || len(data) == 0 {
		return nil, fail("err.bad_request")
	}
	switch format {
	case "pdf":
		if data, err = pdfFrom(data, p); err != nil {
			return nil, fail("err.save", err.Error())
		}
	case "webp", "avif":
		// The page sends a PNG: its webview cannot write these formats.
		if data, err = encode.FromPNG(data, format, p.int("quality")); err != nil {
			return nil, fail("err.save", err.Error())
		}
	}

	path := p.str("path")
	if p.bool("ask") || path == "" {
		if !a.gui {
			if path == "" {
				return nil, fail("err.need_path")
			}
		} else {
			dir, name := filepath.Dir(path), filepath.Base(path)
			if path == "" || !dirExists(dir) {
				dir, _ = os.UserHomeDir()
				if name == "" || name == "." {
					name = "image" + ext
				}
			}
			chosen, err := runtime.SaveFileDialog(a.ctx, runtime.SaveDialogOptions{
				DefaultDirectory: dir, DefaultFilename: name, CanCreateDirectories: true,
				Filters: []runtime.FileFilter{{DisplayName: strings.ToUpper(format), Pattern: "*" + ext}},
			})
			if err != nil {
				return nil, err
			}
			if chosen == "" {
				return map[string]any{"cancelled": true}, nil
			}
			path = chosen
		}
	}
	if !filepath.IsAbs(path) {
		return nil, fail("err.need_absolute")
	}
	if !strings.EqualFold(filepath.Ext(path), ext) && !(format == "jpg" && strings.EqualFold(filepath.Ext(path), ".jpeg")) {
		path += ext
	}
	path, err = writeAtomic(path, data, p.bool("unique"))
	if err != nil {
		return nil, fail("err.save", err.Error())
	}
	a.allow(path)
	e, _ := library.Stat(path)
	return e, nil
}

func dirExists(dir string) bool {
	info, err := os.Stat(dir)
	return err == nil && info.IsDir()
}

// Reserve each candidate at creation time. Never fall back to overwriting
// the original if all numbered names are taken.
func createUnique(path string, create func(string) error) (string, error) {
	ext := filepath.Ext(path)
	base := strings.TrimSuffix(path, ext)
	next := path
	for i := 1; i < 10000; i++ {
		if i > 1 {
			next = fmt.Sprintf("%s (%d)%s", base, i, ext)
		}
		err := create(next)
		if err == nil {
			return next, nil
		}
		if !errors.Is(err, os.ErrExist) {
			return "", err
		}
	}
	return "", fmt.Errorf("%s: %w", path, os.ErrExist)
}

func writeAtomic(path string, data []byte, unique bool) (string, error) {
	tmp, err := os.CreateTemp(filepath.Dir(path), ".pixmark-*")
	if err != nil {
		return "", err
	}
	defer os.Remove(tmp.Name())
	if _, err := tmp.Write(data); err != nil {
		tmp.Close()
		return "", err
	}
	if err := tmp.Close(); err != nil {
		return "", err
	}
	// Keep CreateTemp's private permissions for signed documents.
	if unique {
		return createUnique(path, func(name string) error {
			// Link publishes the complete file without replacing an existing name.
			// On filesystems without hard links, reserve the name exclusively.
			if err := os.Link(tmp.Name(), name); err == nil || errors.Is(err, os.ErrExist) {
				return err
			}
			f, err := os.OpenFile(name, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0o600)
			if err != nil {
				return err
			}
			if err = f.Close(); err == nil {
				err = os.Rename(tmp.Name(), name)
			}
			if err != nil {
				_ = os.Remove(name)
			}
			return err
		})
	}
	return path, os.Rename(tmp.Name(), path)
}

// reveal opens the file manager at a file (selected where the system can) or
// at a folder.
func reveal(path string, isDir bool) error {
	if path == "" {
		return fail("err.bad_request")
	}
	switch goruntime.GOOS {
	case "windows":
		if isDir {
			return exec.Command("explorer", path).Start()
		}
		return exec.Command("explorer", "/select,", path).Start()
	case "darwin":
		if isDir {
			return exec.Command("open", path).Start()
		}
		return exec.Command("open", "-R", path).Start()
	default:
		if !isDir {
			if info, err := os.Stat(path); err != nil || !info.IsDir() {
				path = filepath.Dir(path)
			}
		}
		return exec.Command("xdg-open", path).Start()
	}
}

// ── payload helpers ─────────────────────────────────────────────────────────

type args map[string]any

func (p args) str(key string) string {
	if v, ok := p[key].(string); ok {
		return strings.TrimSpace(v)
	}
	return ""
}

func (p args) int(key string) int {
	switch v := p[key].(type) {
	case float64:
		return int(v)
	case int:
		return v
	}
	return 0
}

func (p args) bool(key string) bool {
	v, _ := p[key].(bool)
	return v
}

func (p args) strings(key string) []string {
	raw, _ := p[key].([]any)
	out := make([]string, 0, len(raw))
	for _, v := range raw {
		if s, ok := v.(string); ok && s != "" {
			out = append(out, s)
		}
	}
	return out
}
