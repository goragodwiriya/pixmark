package main

import (
	"encoding/base64"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"strings"

	"github.com/wailsapp/wails/v2/pkg/runtime"

	"github.com/goragodwiriya/pixmark/internal/library"
	"github.com/goragodwiriya/pixmark/internal/project"
)

// saveProject writes a work file. The page sends the document and, for each
// picture in it, either the bytes ("data") or the path of the file it was
// read from, whose bytes are then copied in as they are.
//
// Unlike an exported picture, saving again replaces the work file. Without a
// window there is no save dialog: with ask the file goes back to the page,
// which downloads it.
func (a *App) saveProject(payload args) (any, error) {
	document, err := json.Marshal(payload["document"])
	if err != nil {
		return nil, fail("err.bad_request")
	}
	f := project.File{Document: document}
	list, _ := payload["images"].([]any)
	for _, item := range list {
		m, _ := item.(map[string]any)
		img := args(m)
		var data []byte
		if path := img.str("path"); path != "" {
			if !library.IsImage(path) || !a.canRead(path) {
				return nil, fail("err.not_allowed")
			}
			if data, err = os.ReadFile(path); err != nil {
				return nil, fail("err.missing", path)
			}
		} else if data, err = base64.StdEncoding.DecodeString(img.str("data")); err != nil || len(data) == 0 {
			return nil, fail("err.bad_request")
		}
		f.Images = append(f.Images, project.Image{Name: img.str("name"), Data: data})
	}
	if f.Preview, err = base64.StdEncoding.DecodeString(payload.str("preview")); err != nil {
		return nil, fail("err.bad_request")
	}
	data, err := project.Encode(f)
	if err != nil {
		return nil, fail("err.save", err.Error())
	}

	path := payload.str("path")
	if payload.bool("ask") && !a.gui {
		return map[string]any{"data": base64.StdEncoding.EncodeToString(data)}, nil
	}
	if payload.bool("ask") {
		if path, err = a.askSavePath(path, "untitled"+project.Ext, "Pixmark", project.Ext); err != nil {
			return nil, err
		}
		if path == "" {
			return map[string]any{"cancelled": true}, nil
		}
	}
	if path == "" {
		return nil, fail("err.need_path")
	}
	if !filepath.IsAbs(path) {
		return nil, fail("err.need_absolute")
	}
	// A name typed without the extension gets it; the save dialog has not
	// asked about replacing that file, so an existing one is kept.
	unique := false
	if !project.Is(path) {
		path += project.Ext
		unique = true
	}
	if path, err = writeAtomic(path, data, unique); err != nil {
		return nil, fail("err.save", err.Error())
	}
	a.allow(path)
	_ = a.store.AddRecent(path)
	e, _ := library.Stat(path)
	return e, nil
}

// askSavePath opens the save dialog at a suggested path; "" means cancelled.
func (a *App) askSavePath(path, fallback, kind, ext string) (string, error) {
	dir, name := filepath.Dir(path), filepath.Base(path)
	if path == "" || !dirExists(dir) {
		dir, _ = os.UserHomeDir()
		if name == "" || name == "." {
			name = fallback
		}
	}
	return runtime.SaveFileDialog(a.ctx, runtime.SaveDialogOptions{
		DefaultDirectory: dir, DefaultFilename: name, CanCreateDirectories: true,
		Filters: []runtime.FileFilter{{DisplayName: kind, Pattern: "*" + ext}},
	})
}

// openProject reads a work file the user opened, or (without a window) the
// bytes of one picked in the browser.
func (a *App) openProject(p args) (any, error) {
	path := p.str("path")
	out := map[string]any{}
	var data []byte
	var err error
	if path != "" {
		if !project.Is(path) || !a.canRead(path) {
			return nil, fail("err.not_allowed")
		}
		if data, err = os.ReadFile(path); err != nil {
			return nil, fail("err.missing", path)
		}
	} else if data, err = base64.StdEncoding.DecodeString(p.str("data")); err != nil || len(data) == 0 {
		return nil, fail("err.bad_request")
	}
	f, err := project.Decode(data)
	if errors.Is(err, project.ErrInvalid) {
		return nil, fail("err.project")
	}
	if err != nil {
		return nil, err
	}
	images := make([]map[string]any, 0, len(f.Images))
	for _, img := range f.Images {
		images = append(images, map[string]any{
			"name": img.Name,
			"type": library.ContentType(img.Name),
			"data": base64.StdEncoding.EncodeToString(img.Data),
		})
	}
	out["document"], out["images"] = f.Document, images
	if path != "" {
		_ = a.store.AddRecent(path)
	}
	return out, nil
}

// canOpen: the kinds of files that open as the main picture.
func canOpen(name string) bool { return library.IsImage(name) || project.Is(name) }

var imagePattern = "*.jpg;*.jpeg;*.png;*.webp;*.avif;*.gif;*.bmp;*.JPG;*.JPEG;*.PNG;*.WEBP;*.AVIF"

// openFilters are the file kinds of the open dialog. Work files are offered
// only where one can be opened, not where a picture is wanted.
func openFilters(projects bool) []runtime.FileFilter {
	images := runtime.FileFilter{DisplayName: "Images (*.jpg, *.png, *.webp, *.avif, *.gif, *.bmp)", Pattern: imagePattern}
	if !projects {
		return []runtime.FileFilter{images}
	}
	work := "*" + project.Ext
	return []runtime.FileFilter{
		{DisplayName: "Images, Pixmark (*.jpg, *.png, *.webp, *.avif, " + work + ")", Pattern: strings.Join([]string{imagePattern, work}, ";")},
		{DisplayName: "Pixmark (" + work + ")", Pattern: work},
	}
}
