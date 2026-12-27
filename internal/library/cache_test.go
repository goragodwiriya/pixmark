package library

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestCacheLifecycle(t *testing.T) {
	dir := t.TempDir()
	cache, err := NewThumbs(dir, "test")
	if err != nil {
		t.Fatal(err)
	}
	key := func(digit string) string { return filepath.Join(strings.Repeat(digit, 2), strings.Repeat(digit, 40)) }
	add := func(digit string, age time.Duration) string {
		name := key(digit)
		cache.store(name, make([]byte, 400<<10), 0)
		when := time.Now().Add(-age)
		if err := os.Chtimes(filepath.Join(dir, name), when, when); err != nil {
			t.Fatal(err)
		}
		return name
	}
	expired := add("a", 31*24*time.Hour)
	reused := add("b", 10*24*time.Hour)
	older := add("c", 2*24*time.Hour)
	stats, err := cache.Maintain(1, false)
	if err != nil || stats.Count != 2 || stats.Bytes != 800<<10 {
		t.Fatalf("expiry: %+v %v", stats, err)
	}
	if _, err := os.Stat(filepath.Join(dir, expired)); !os.IsNotExist(err) {
		t.Fatal("expired thumbnail survived")
	}
	if data, _ := cache.cached(reused); len(data) == 0 {
		t.Fatal("cache miss")
	}
	latest := key("d")
	_, generation := cache.cached(latest)
	cache.store(latest, make([]byte, 400<<10), generation)
	if _, err := os.Stat(filepath.Join(dir, older)); !os.IsNotExist(err) {
		t.Fatal("least recently used entry survived overflow")
	}
	for _, name := range []string{latest, reused} {
		if data, _ := cache.cached(name); len(data) == 0 {
			t.Fatalf("lost recent entry %s", name)
		}
	}
	stats, err = cache.Maintain(0, true)
	if err != nil || stats.Count != 0 || stats.Bytes != 0 || stats.LimitMiB != 1 {
		t.Fatalf("clear: %+v %v", stats, err)
	}
	cache.store(latest, []byte("late render"), generation)
	if data, _ := cache.cached(latest); len(data) != 0 {
		t.Fatal("clear lost race with render")
	}
}

func TestClearOnlyRemovesThumbnailFiles(t *testing.T) {
	dir := t.TempDir()
	cache, err := NewThumbs(dir, "test")
	if err != nil {
		t.Fatal(err)
	}
	outside := t.TempDir()
	_ = os.Mkdir(filepath.Join(dir, "aa"), 0o700)
	files := []string{
		filepath.Join(dir, "card.jpg"), filepath.Join(dir, "aa", "notes"),
		filepath.Join(dir, "aa", strings.Repeat("b", 40)), filepath.Join(outside, strings.Repeat("c", 40)),
	}
	for _, name := range files {
		if err := os.WriteFile(name, []byte("keep"), 0o600); err != nil {
			t.Fatal(err)
		}
	}
	if err := os.Symlink(outside, filepath.Join(dir, "cc")); err != nil {
		t.Log(err)
	}
	link := filepath.Join(dir, "aa", strings.Repeat("a", 40))
	linked := os.Symlink(files[0], link) == nil
	if _, err := cache.Maintain(0, true); err != nil {
		t.Fatal(err)
	}
	if linked {
		files = append(files, link)
	}
	for _, name := range files {
		if data, err := os.ReadFile(name); err != nil || string(data) != "keep" {
			t.Errorf("modified unrelated file %s", name)
		}
	}
}
