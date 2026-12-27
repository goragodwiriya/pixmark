// Package config keeps the app's own small files: settings.json (theme,
// language, the linked folders, favourites, recently opened files, export
// choices) and templates.json (the reusable stamps). Neither ever holds image
// bytes - only paths to the user's own files.
package config

import (
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
	"time"
)

// AppName names the config and cache folders.
const AppName = "pixmark"

// LegacyName is the name the app had before; its folders are moved over once.
const LegacyName = "img-editor"

const maxRecent = 30

// Root is a folder the user linked into the library. Unlinking a root only
// forgets it; the folder and its files are never touched.
type Root struct {
	ID   string `json:"id"`
	Name string `json:"name"`
	Path string `json:"path"`
}

// Export holds the last choices of the save dialog.
type Export struct {
	Format     string `json:"format"`     // jpg | png | webp | avif | pdf
	Quality    int    `json:"quality"`    // encoder quality
	Suffix     string `json:"suffix"`     // added to the original name
	PdfPage    string `json:"pdfPage"`    // image | a4 | a4-card
	Next       bool   `json:"next"`       // save next to the original
	Scale      int    `json:"scale"`      // percent
	Background string `json:"background"` // opaque export colour
}

// Settings is settings.json.
type Settings struct {
	CacheMiB  int      `json:"cacheMiB"`
	Theme     string   `json:"theme"`
	Language  string   `json:"language"`
	Roots     []Root   `json:"roots"`
	Favorites []string `json:"favorites"`
	Recent    []string `json:"recent"`
	// Tags are the user's own labels on files, by path ("card", "signature").
	// They live here, never in the pictures.
	Tags   map[string][]string `json:"tags"`
	Export Export              `json:"export"`
}

// Template is one saved stamp. Layers is kept as the page wrote it (the Go
// side only needs the image paths inside, see ImagePaths).
type Template struct {
	ID      string          `json:"id"`
	Name    string          `json:"name"`
	Layers  json.RawMessage `json:"layers"`
	Created int64           `json:"created"`
	Updated int64           `json:"updated"`
}

// Store reads and writes the config folder. All methods are safe for
// concurrent use.
type Store struct {
	Dir string

	mu        sync.Mutex
	settings  Settings
	templates []Template
}

// Defaults are the settings of a fresh install.
func Defaults() Settings {
	return Settings{
		Theme:    "dark",
		CacheMiB: 256,
		Export:   Export{Format: "jpg", Quality: 92, Suffix: "-signed", PdfPage: "a4-card", Next: true, Scale: 100, Background: "#ffffff"},
	}
}

// Open loads the config folder, creating it when needed. An empty dir means
// <user config dir>/pixmark.
func Open(dir string) (*Store, error) {
	if dir == "" {
		base, err := os.UserConfigDir()
		if err != nil {
			return nil, err
		}
		dir = filepath.Join(base, AppName)
	}
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return nil, err
	}
	s := &Store{Dir: dir, settings: Defaults()}
	if err := readJSON(s.settingsFile(), &s.settings); err != nil {
		return nil, err
	}
	normalise(&s.settings)
	if err := readJSON(s.templatesFile(), &s.templates); err != nil {
		return nil, err
	}
	return s, nil
}

func (s *Store) settingsFile() string  { return filepath.Join(s.Dir, "settings.json") }
func (s *Store) templatesFile() string { return filepath.Join(s.Dir, "templates.json") }

// Settings returns a copy of the current settings.
func (s *Store) Settings() Settings {
	s.mu.Lock()
	defer s.mu.Unlock()
	return clone(s.settings)
}

// Update changes the settings and writes them to disk.
func (s *Store) Update(change func(*Settings)) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	next := clone(s.settings)
	change(&next)
	normalise(&next)
	if err := writeJSON(s.settingsFile(), next); err != nil {
		return err
	}
	s.settings = next
	return nil
}

// AddRoot links a folder, or returns the existing link to the same folder.
func (s *Store) AddRoot(path, name string) (Root, error) {
	path = filepath.Clean(path)
	var root Root
	err := s.Update(func(st *Settings) {
		for _, r := range st.Roots {
			if samePath(r.Path, path) {
				root = r
				return
			}
		}
		if name == "" {
			name = filepath.Base(path)
		}
		root = Root{ID: NewID(), Name: name, Path: path}
		st.Roots = append(st.Roots, root)
	})
	return root, err
}

// RemoveRoot forgets a linked folder (the folder itself stays).
func (s *Store) RemoveRoot(id string) error {
	return s.Update(func(st *Settings) {
		out := st.Roots[:0]
		for _, r := range st.Roots {
			if r.ID != id {
				out = append(out, r)
			}
		}
		st.Roots = out
	})
}

// RenameRoot changes the label of a linked folder.
func (s *Store) RenameRoot(id, name string) error {
	name = strings.TrimSpace(name)
	if name == "" {
		return errors.New("empty name")
	}
	return s.Update(func(st *Settings) {
		for i := range st.Roots {
			if st.Roots[i].ID == id {
				st.Roots[i].Name = name
			}
		}
	})
}

// SetFavorite stars or unstars a file.
func (s *Store) SetFavorite(path string, on bool) error {
	path = filepath.Clean(path)
	return s.Update(func(st *Settings) {
		st.Favorites = without(st.Favorites, path)
		if on {
			st.Favorites = append([]string{path}, st.Favorites...)
		}
	})
}

// Limits on tags: enough to label, not to write notes.
const (
	maxTagLen     = 40
	maxTagsOnFile = 20
)

// CleanTags trims, folds runs of spaces, drops empties, cuts long tags and
// keeps the first spelling of tags that differ only in case.
func CleanTags(tags []string) []string {
	out := []string{}
	seen := map[string]bool{}
	for _, tag := range tags {
		tag = strings.Join(strings.Fields(strings.TrimPrefix(strings.TrimSpace(tag), "#")), " ")
		if r := []rune(tag); len(r) > maxTagLen {
			tag = strings.TrimSpace(string(r[:maxTagLen]))
		}
		key := strings.ToLower(tag)
		if tag == "" || seen[key] {
			continue
		}
		seen[key] = true
		out = append(out, tag)
		if len(out) == maxTagsOnFile {
			break
		}
	}
	return out
}

// SetTags replaces the tags of one file; no tags forgets the file.
func (s *Store) SetTags(path string, tags []string) error {
	path = filepath.Clean(path)
	tags = CleanTags(tags)
	return s.Update(func(st *Settings) {
		for p := range st.Tags {
			if samePath(p, path) {
				delete(st.Tags, p)
			}
		}
		if len(tags) > 0 {
			st.Tags[path] = tags
		}
	})
}

// RenameTag renames a tag on every file (case-insensitive match). Renaming
// onto a tag a file already has merges the two.
func (s *Store) RenameTag(from, to string) error {
	return s.editTags(from, func(tags []string, i int) []string {
		tags[i] = to
		return tags
	})
}

// DeleteTag takes a tag off every file.
func (s *Store) DeleteTag(tag string) error {
	return s.editTags(tag, func(tags []string, i int) []string {
		return append(tags[:i], tags[i+1:]...)
	})
}

func (s *Store) editTags(tag string, edit func(tags []string, i int) []string) error {
	tag = strings.ToLower(strings.TrimSpace(tag))
	return s.Update(func(st *Settings) {
		for p, tags := range st.Tags {
			tags = append([]string{}, tags...)
			for i := range tags {
				if strings.ToLower(tags[i]) == tag {
					tags = CleanTags(edit(tags, i))
					break
				}
			}
			if len(tags) == 0 {
				delete(st.Tags, p)
			} else {
				st.Tags[p] = tags
			}
		}
	})
}

// AddRecent puts a file at the top of the recently opened list.
func (s *Store) AddRecent(path string) error {
	path = filepath.Clean(path)
	return s.Update(func(st *Settings) {
		st.Recent = append([]string{path}, without(st.Recent, path)...)
		if len(st.Recent) > maxRecent {
			st.Recent = st.Recent[:maxRecent]
		}
	})
}

// ClearRecent empties the recently opened list (the files stay where they are).
func (s *Store) ClearRecent() error {
	return s.Update(func(st *Settings) { st.Recent = []string{} })
}

// RemoveRecent drops entries from the recent list.
func (s *Store) RemoveRecent(paths []string) error {
	return s.Update(func(st *Settings) {
		for _, p := range paths {
			st.Recent = without(st.Recent, filepath.Clean(p))
		}
	})
}

// Templates returns the saved stamps, newest first.
func (s *Store) Templates() []Template {
	s.mu.Lock()
	defer s.mu.Unlock()
	out := make([]Template, len(s.templates))
	copy(out, s.templates)
	return out
}

// SaveTemplate adds a stamp, or replaces the one with the same ID.
func (s *Store) SaveTemplate(t Template) (Template, error) {
	t.Name = strings.TrimSpace(t.Name)
	if t.Name == "" {
		return t, errors.New("empty template name")
	}
	if len(t.Layers) == 0 || !json.Valid(t.Layers) {
		return t, errors.New("template has no layers")
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	now := time.Now().UnixMilli()
	next := make([]Template, 0, len(s.templates)+1)
	if t.ID == "" {
		t.ID = NewID()
		t.Created = now
	}
	t.Updated = now
	replaced := false
	for _, old := range s.templates {
		if old.ID == t.ID {
			if t.Created == 0 {
				t.Created = old.Created
			}
			next = append(next, t)
			replaced = true
			continue
		}
		next = append(next, old)
	}
	if !replaced {
		next = append([]Template{t}, next...)
	}
	if err := writeJSON(s.templatesFile(), next); err != nil {
		return t, err
	}
	s.templates = next
	return t, nil
}

// DeleteTemplate removes a stamp.
func (s *Store) DeleteTemplate(id string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	next := make([]Template, 0, len(s.templates))
	for _, t := range s.templates {
		if t.ID != id {
			next = append(next, t)
		}
	}
	if err := writeJSON(s.templatesFile(), next); err != nil {
		return err
	}
	s.templates = next
	return nil
}

// ImagePaths lists the files the image layers (and an image watermark) of a
// template point at.
func (t Template) ImagePaths() []string {
	var layers []struct {
		Type string `json:"type"`
		Src  string `json:"src"`
	}
	if json.Unmarshal(t.Layers, &layers) != nil {
		return nil
	}
	var out []string
	for _, l := range layers {
		if (l.Type == "image" || l.Type == "watermark") && l.Src != "" && !strings.HasPrefix(l.Src, "data:") {
			out = append(out, l.Src)
		}
	}
	return out
}

// NewID returns a short random identifier.
func NewID() string {
	b := make([]byte, 8)
	_, _ = rand.Read(b)
	return hex.EncodeToString(b)
}

func ValidCacheLimit(mib int) bool {
	switch mib {
	case 64, 128, 256, 512, 1024:
		return true
	}
	return false
}

func normalise(s *Settings) {
	d := Defaults()
	if !ValidCacheLimit(s.CacheMiB) {
		s.CacheMiB = d.CacheMiB
	}
	if s.Theme != "dark" && s.Theme != "light" {
		s.Theme = d.Theme
	}
	switch s.Export.Format {
	case "jpg", "png", "webp", "avif", "pdf":
	default:
		s.Export.Format = d.Export.Format
	}
	if s.Export.Quality < 1 || s.Export.Quality > 100 {
		s.Export.Quality = d.Export.Quality
	}
	if s.Export.Scale < 10 || s.Export.Scale > 400 {
		s.Export.Scale = d.Export.Scale
	}
	bg := s.Export.Background
	if len(bg) != 7 || bg[0] != '#' {
		s.Export.Background = d.Export.Background
	} else if _, err := hex.DecodeString(bg[1:]); err != nil {
		s.Export.Background = d.Export.Background
	}
	switch s.Export.PdfPage {
	case "image", "a4", "a4-card":
	default:
		s.Export.PdfPage = d.Export.PdfPage
	}
	if s.Roots == nil {
		s.Roots = []Root{}
	}
	if s.Favorites == nil {
		s.Favorites = []string{}
	}
	if s.Recent == nil {
		s.Recent = []string{}
	}
	if s.Tags == nil {
		s.Tags = map[string][]string{}
	}
}

func clone(s Settings) Settings {
	out := s
	out.Roots = append([]Root{}, s.Roots...)
	out.Favorites = append([]string{}, s.Favorites...)
	out.Recent = append([]string{}, s.Recent...)
	out.Tags = make(map[string][]string, len(s.Tags))
	for p, tags := range s.Tags {
		out.Tags[p] = append([]string{}, tags...)
	}
	return out
}

func without(list []string, path string) []string {
	out := make([]string, 0, len(list))
	for _, p := range list {
		if !samePath(p, path) {
			out = append(out, p)
		}
	}
	return out
}

func samePath(a, b string) bool {
	a, b = filepath.Clean(a), filepath.Clean(b)
	if os.PathSeparator == '\\' {
		return strings.EqualFold(a, b)
	}
	return a == b
}

func readJSON(path string, into any) error {
	data, err := os.ReadFile(path)
	if errors.Is(err, os.ErrNotExist) {
		return nil
	}
	if err != nil {
		return err
	}
	if len(strings.TrimSpace(string(data))) == 0 {
		return nil
	}
	return json.Unmarshal(data, into)
}

// writeJSON replaces a file atomically so a crash never leaves half a file.
func writeJSON(path string, value any) error {
	data, err := json.MarshalIndent(value, "", "  ")
	if err != nil {
		return err
	}
	tmp, err := os.CreateTemp(filepath.Dir(path), ".tmp-*")
	if err != nil {
		return err
	}
	defer os.Remove(tmp.Name())
	if _, err := tmp.Write(append(data, '\n')); err != nil {
		tmp.Close()
		return err
	}
	if err := tmp.Close(); err != nil {
		return err
	}
	return os.Rename(tmp.Name(), path)
}

// MoveLegacyDirs renames <base>/img-editor to <base>/pixmark in each base
// folder, so settings, stamps, thumbnails and the page's own storage carry
// over to the new name. It does nothing when the new folder exists already
// or the old one does not. Returns the folders it moved.
func MoveLegacyDirs(bases ...string) []string {
	var moved []string
	for _, base := range bases {
		if base == "" {
			continue
		}
		old, cur := filepath.Join(base, LegacyName), filepath.Join(base, AppName)
		if _, err := os.Lstat(cur); err == nil {
			continue
		}
		if info, err := os.Lstat(old); err != nil || !info.IsDir() {
			continue
		}
		if os.Rename(old, cur) == nil {
			moved = append(moved, cur)
		}
	}
	return moved
}

// DefaultBases lists the user's config and cache folders and, on Linux, the
// data folder where WebKitGTK keeps the page's local storage.
func DefaultBases() []string {
	var out []string
	if d, err := os.UserConfigDir(); err == nil {
		out = append(out, d)
	}
	if d, err := os.UserCacheDir(); err == nil {
		out = append(out, d)
	}
	if runtime.GOOS == "linux" {
		if d := os.Getenv("XDG_DATA_HOME"); filepath.IsAbs(d) {
			out = append(out, d)
		} else if h, err := os.UserHomeDir(); err == nil {
			out = append(out, filepath.Join(h, ".local", "share"))
		}
	}
	return out
}
