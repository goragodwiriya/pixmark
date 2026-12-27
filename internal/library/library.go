// Package library lists the user's own folders and makes thumbnails of the
// images in them. Nothing is copied: the library is a view onto the folders,
// and the thumbnail cache can be deleted at any time.
package library

import (
	"os"
	"path/filepath"
	"sort"
	"strings"

	"github.com/goragodwiriya/pixmark/internal/project"
)

// Entry is one row of a folder listing.
type Entry struct {
	Name string `json:"name"`
	Path string `json:"path"`
	Dir  bool   `json:"dir"`
	Size int64  `json:"size"`
	Mod  int64  `json:"mod"` // unix milliseconds
}

var imageTypes = map[string]string{
	".jpg":  "image/jpeg",
	".jpeg": "image/jpeg",
	".png":  "image/png",
	".webp": "image/webp",
	".avif": "image/avif",
	".gif":  "image/gif",
	".bmp":  "image/bmp",
}

// ContentType is the MIME type of an image file name, or "" when the name is
// not an image this app opens.
func ContentType(name string) string {
	return imageTypes[strings.ToLower(filepath.Ext(name))]
}

// IsImage reports whether a file name is an image this app opens.
func IsImage(name string) bool { return ContentType(name) != "" }

// List returns the sub-folders, images and work files of dir: folders first, then files,
// each sorted by name. Hidden entries (a leading dot) are skipped.
func List(dir string) ([]Entry, error) {
	items, err := os.ReadDir(dir)
	if err != nil {
		return nil, err
	}
	dirs := []Entry{}
	images := []Entry{}
	for _, item := range items {
		name := item.Name()
		if strings.HasPrefix(name, ".") {
			continue
		}
		full := filepath.Join(dir, name)
		info, err := item.Info()
		if err != nil {
			continue
		}
		if info.Mode()&os.ModeSymlink != 0 {
			// Follow links so a linked folder or image still shows.
			if target, err := os.Stat(full); err == nil {
				info = target
			} else {
				continue
			}
		}
		switch {
		case info.IsDir():
			dirs = append(dirs, Entry{Name: name, Path: full, Dir: true, Mod: info.ModTime().UnixMilli()})
		case IsImage(name) || project.Is(name):
			images = append(images, Entry{Name: name, Path: full, Size: info.Size(), Mod: info.ModTime().UnixMilli()})
		}
	}
	byName := func(list []Entry) {
		sort.Slice(list, func(i, j int) bool {
			return strings.ToLower(list[i].Name) < strings.ToLower(list[j].Name)
		})
	}
	byName(dirs)
	byName(images)
	return append(dirs, images...), nil
}

// Stat describes one file, for the favourites and recent lists.
func Stat(path string) (Entry, error) {
	info, err := os.Stat(path)
	if err != nil {
		return Entry{}, err
	}
	return Entry{
		Name: filepath.Base(path),
		Path: path,
		Dir:  info.IsDir(),
		Size: info.Size(),
		Mod:  info.ModTime().UnixMilli(),
	}, nil
}

// Within reports whether path is root itself or inside it.
func Within(root, path string) bool {
	root, path = filepath.Clean(root), filepath.Clean(path)
	if os.PathSeparator == '\\' {
		root, path = strings.ToLower(root), strings.ToLower(path)
	}
	rel, err := filepath.Rel(root, path)
	if err != nil {
		return false
	}
	return rel == "." || (rel != ".." && !strings.HasPrefix(rel, ".."+string(os.PathSeparator)))
}
