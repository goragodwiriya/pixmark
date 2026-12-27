package config

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestOpenFreshUsesDefaults(t *testing.T) {
	s, err := Open(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	got := s.Settings()
	if got.Theme != "dark" || got.Export.Format != "jpg" || got.Export.Quality != 92 || got.Export.PdfPage != "a4-card" {
		t.Fatalf("defaults: %+v", got)
	}
	if got.Roots == nil || got.Favorites == nil || got.Recent == nil {
		t.Fatal("lists must be empty, not nil, so the page gets [] instead of null")
	}
}

func TestBadValuesAreNormalised(t *testing.T) {
	dir := t.TempDir()
	bad := `{"theme":"pink","export":{"format":"gif","quality":0,"pdfPage":"letter"}}`
	if err := os.WriteFile(filepath.Join(dir, "settings.json"), []byte(bad), 0o600); err != nil {
		t.Fatal(err)
	}
	s, err := Open(dir)
	if err != nil {
		t.Fatal(err)
	}
	got := s.Settings()
	if got.Theme != "dark" || got.Export.Format != "jpg" || got.Export.Quality != 92 || got.Export.PdfPage != "a4-card" {
		t.Fatalf("not normalised: %+v", got)
	}
}

func TestRootsAreLinksOnly(t *testing.T) {
	dir := t.TempDir()
	s, err := Open(dir)
	if err != nil {
		t.Fatal(err)
	}
	folder := filepath.Join(dir, "cards")
	r1, err := s.AddRoot(folder, "")
	if err != nil {
		t.Fatal(err)
	}
	if r1.Name != "cards" || r1.ID == "" {
		t.Fatalf("root: %+v", r1)
	}
	r2, _ := s.AddRoot(folder+string(os.PathSeparator), "")
	if r2.ID != r1.ID || len(s.Settings().Roots) != 1 {
		t.Fatal("linking the same folder twice must return the existing link")
	}
	if err := s.RenameRoot(r1.ID, "  บัตร  "); err != nil {
		t.Fatal(err)
	}
	if s.RenameRoot(r1.ID, "   ") == nil {
		t.Fatal("an empty name must be refused")
	}

	// A second Store on the same folder sees what the first one wrote.
	again, err := Open(dir)
	if err != nil {
		t.Fatal(err)
	}
	if roots := again.Settings().Roots; len(roots) != 1 || roots[0].Name != "บัตร" || roots[0].Path != folder {
		t.Fatalf("after reopen: %+v", roots)
	}
	if err := again.RemoveRoot(r1.ID); err != nil {
		t.Fatal(err)
	}
	if len(again.Settings().Roots) != 0 {
		t.Fatal("root not removed")
	}
}

func TestFavoritesAndRecent(t *testing.T) {
	s, err := Open(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	_ = s.SetFavorite("/a/1.jpg", true)
	_ = s.SetFavorite("/a/2.jpg", true)
	_ = s.SetFavorite("/a/1.jpg", true)
	if got := s.Settings().Favorites; len(got) != 2 || got[0] != "/a/1.jpg" {
		t.Fatalf("favourites: %v", got)
	}
	_ = s.SetFavorite("/a/1.jpg", false)
	if got := s.Settings().Favorites; len(got) != 1 || got[0] != "/a/2.jpg" {
		t.Fatalf("unstar: %v", got)
	}

	for i := 0; i < maxRecent+5; i++ {
		_ = s.AddRecent(fmt.Sprintf("/r/%d.jpg", i))
	}
	_ = s.AddRecent("/r/10.jpg")
	got := s.Settings().Recent
	if len(got) != maxRecent || got[0] != "/r/10.jpg" {
		t.Fatalf("recent: len %d first %q", len(got), got[0])
	}
	_ = s.RemoveRecent([]string{"/r/10.jpg"})
	if s.Settings().Recent[0] == "/r/10.jpg" {
		t.Fatal("recent entry not removed")
	}
}

func TestTemplates(t *testing.T) {
	dir := t.TempDir()
	s, err := Open(dir)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := s.SaveTemplate(Template{Name: " ", Layers: json.RawMessage(`[]`)}); err == nil {
		t.Fatal("empty name accepted")
	}
	if _, err := s.SaveTemplate(Template{Name: "x", Layers: json.RawMessage(`[`)}); err == nil {
		t.Fatal("broken layers accepted")
	}
	layers := json.RawMessage(`[{"type":"text","text":"สำเนาถูกต้อง"},{"type":"image","src":"/sig/me.png"},{"type":"image","src":""}]`)
	first, err := s.SaveTemplate(Template{Name: "สำเนาบัตร", Layers: layers})
	if err != nil {
		t.Fatal(err)
	}
	if first.ID == "" || first.Created == 0 {
		t.Fatalf("saved: %+v", first)
	}
	second, _ := s.SaveTemplate(Template{Name: "อื่น", Layers: json.RawMessage(`[]`)})
	if list := s.Templates(); len(list) != 2 || list[0].ID != second.ID {
		t.Fatal("newest template must come first")
	}

	first.Name = "สำเนาบัตร 2"
	first.Created = 0
	updated, err := s.SaveTemplate(first)
	if err != nil {
		t.Fatal(err)
	}
	if updated.Created == 0 || len(s.Templates()) != 2 {
		t.Fatal("update must replace in place and keep the creation time")
	}
	if paths := updated.ImagePaths(); len(paths) != 1 || paths[0] != "/sig/me.png" {
		t.Fatalf("image paths: %v", paths)
	}

	again, _ := Open(dir)
	if len(again.Templates()) != 2 {
		t.Fatal("templates not persisted")
	}
	if err := again.DeleteTemplate(second.ID); err != nil {
		t.Fatal(err)
	}
	if list := again.Templates(); len(list) != 1 || list[0].Name != "สำเนาบัตร 2" {
		t.Fatalf("after delete: %+v", list)
	}
}

func TestMoveLegacyDirs(t *testing.T) {
	base := t.TempDir()
	old := filepath.Join(base, LegacyName)
	if err := os.MkdirAll(old, 0o700); err != nil {
		t.Fatal(err)
	}
	_ = os.WriteFile(filepath.Join(old, "settings.json"), []byte(`{"roots":[]}`), 0o600)
	moved := MoveLegacyDirs(base, "")
	if len(moved) != 1 || moved[0] != filepath.Join(base, AppName) {
		t.Fatalf("moved %v", moved)
	}
	if _, err := os.Stat(filepath.Join(base, AppName, "settings.json")); err != nil {
		t.Fatal("settings did not move:", err)
	}
	if _, err := os.Stat(old); !os.IsNotExist(err) {
		t.Fatal("old folder still there")
	}
	// Both present: the new one wins and the old one is left alone.
	_ = os.MkdirAll(old, 0o700)
	if moved := MoveLegacyDirs(base); len(moved) != 0 {
		t.Fatalf("moved over an existing folder: %v", moved)
	}
	if _, err := os.Stat(old); err != nil {
		t.Fatal("old folder touched:", err)
	}
}

func TestTags(t *testing.T) {
	s, err := Open(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	if got := CleanTags([]string{" #บัตร ", "บัตร", "Sign  ature", "sign ature", "", strings.Repeat("ก", 50)}); len(got) != 3 ||
		got[0] != "บัตร" || got[1] != "Sign ature" || len([]rune(got[2])) != maxTagLen {
		t.Fatalf("CleanTags = %q", got)
	}
	_ = s.SetTags("/a/1.jpg", []string{"card", "work"})
	_ = s.SetTags("/a/2.jpg", []string{"Card"})
	_ = s.RenameTag("CARD", "id card")
	tags := s.Settings().Tags
	if len(tags["/a/1.jpg"]) != 2 || tags["/a/1.jpg"][0] != "id card" || tags["/a/2.jpg"][0] != "id card" {
		t.Fatalf("after rename %v", tags)
	}
	_ = s.RenameTag("work", "id card") // merges
	if got := s.Settings().Tags["/a/1.jpg"]; len(got) != 1 {
		t.Fatalf("after merge %v", got)
	}
	_ = s.DeleteTag("ID CARD")
	if got := s.Settings().Tags; len(got) != 0 {
		t.Fatalf("after delete %v", got)
	}
	_ = s.SetTags("/a/3.jpg", []string{"x"})
	_ = s.SetTags("/a/3.jpg", nil)
	if got := s.Settings().Tags; len(got) != 0 {
		t.Fatalf("empty tags should forget the file: %v", got)
	}
	// Stored and read back.
	_ = s.SetTags("/a/4.jpg", []string{"logo"})
	s2, _ := Open(s.Dir)
	if got := s2.Settings().Tags["/a/4.jpg"]; len(got) != 1 || got[0] != "logo" {
		t.Fatalf("reloaded %v", got)
	}
}

func TestExportSettingsSurviveReopen(t *testing.T) {
	for _, format := range []string{"webp", "avif"} {
		dir := t.TempDir()
		store, err := Open(dir)
		if err != nil {
			t.Fatal(err)
		}
		want := Defaults().Export
		want.Format, want.Scale, want.Background = format, 155, "#aaBBcc"
		want.Next = false
		if err := store.Update(func(s *Settings) { s.Export = want }); err != nil {
			t.Fatal(err)
		}
		reopened, err := Open(dir)
		if err != nil {
			t.Fatal(err)
		}
		if got := reopened.Settings().Export; got != want {
			t.Fatalf("got %+v, want %+v", got, want)
		}
	}
}
