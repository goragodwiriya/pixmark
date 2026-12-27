package library

import (
	"crypto/rand"
	"errors"
	"io/fs"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"time"
)

const (
	cacheLifetime = 30 * 24 * time.Hour
	cacheInterval = 24 * time.Hour
)

type CacheStats struct {
	Bytes    int64 `json:"bytes"`
	Count    int   `json:"count"`
	LimitMiB int   `json:"limitMiB"`
}

type cacheEntry struct {
	name string
	size int64
	used time.Time
}

// A custom --cache may contain unrelated data. Only manage regular files
// named <first two hex digits>/<40 lowercase hex digits> under this root.
func hexName(s string, n int) bool {
	return len(s) == n && strings.Trim(s, "0123456789abcdef") == ""
}

func cacheFiles(root *os.Root) ([]cacheEntry, error) {
	entries, err := fs.ReadDir(root.FS(), ".")
	if err != nil {
		return nil, err
	}
	var files []cacheEntry
	for _, dir := range entries {
		if !dir.IsDir() || !hexName(dir.Name(), 2) {
			continue
		}
		items, err := fs.ReadDir(root.FS(), dir.Name())
		if errors.Is(err, fs.ErrNotExist) {
			continue
		}
		if err != nil {
			return nil, err
		}
		for _, item := range items {
			if !hexName(item.Name(), 40) || !strings.HasPrefix(item.Name(), dir.Name()) || !item.Type().IsRegular() {
				continue
			}
			info, err := item.Info()
			if errors.Is(err, fs.ErrNotExist) {
				continue
			}
			if err != nil {
				return nil, err
			}
			if info.Mode().IsRegular() {
				files = append(files, cacheEntry{filepath.Join(dir.Name(), item.Name()), info.Size(), info.ModTime()})
			}
		}
	}
	return files, nil
}

// Maintain applies a new budget (zero keeps the current one), or clears
// thumbnails. A render already in flight must not repopulate a cleared cache.
func (t *Thumbs) Maintain(limitMiB int, clear bool) (CacheStats, error) {
	t.mu.Lock()
	defer t.mu.Unlock()
	if limitMiB > 0 {
		t.limit = int64(limitMiB) << 20
	}
	if clear {
		t.generation++
	}
	root, err := os.OpenRoot(t.Dir)
	if err != nil {
		return CacheStats{}, err
	}
	defer root.Close()
	return t.prune(root, time.Now(), clear)
}

// Called under mu at startup, daily on use and when writes exceed the
// budget. Evict to 90% on overflow to avoid a full scan on every new file.
func (t *Thumbs) prune(root *os.Root, now time.Time, clear bool) (CacheStats, error) {
	files, err := cacheFiles(root)
	if err != nil {
		return CacheStats{}, err
	}
	stats := CacheStats{LimitMiB: int(t.limit >> 20), Count: len(files)}
	for _, f := range files {
		stats.Bytes += f.size
	}
	target := t.limit
	if stats.Bytes > target && !clear {
		target = target * 9 / 10
		sort.Slice(files, func(i, j int) bool { return files[i].used.Before(files[j].used) })
	}
	expiry := now.Add(-cacheLifetime)
	for _, f := range files {
		if !clear && f.used.After(expiry) && stats.Bytes <= target {
			continue
		}
		if e := root.Remove(f.name); e != nil && !errors.Is(e, fs.ErrNotExist) {
			err = e
			continue
		}
		stats.Bytes -= f.size
		stats.Count--
	}
	t.used = stats.Bytes
	t.lastScan = now
	return stats, err
}

func (t *Thumbs) cached(name string) ([]byte, uint64) {
	t.mu.Lock()
	defer t.mu.Unlock()
	root, err := os.OpenRoot(t.Dir)
	if err != nil {
		return nil, t.generation
	}
	defer root.Close()
	now := time.Now()
	if now.Sub(t.lastScan) >= cacheInterval {
		_, _ = t.prune(root, now, false)
	}
	dir, err := root.Lstat(filepath.Dir(name))
	if err != nil || !dir.IsDir() {
		return nil, t.generation
	}
	info, err := root.Lstat(name)
	if err != nil || !info.Mode().IsRegular() || info.Size() > t.limit {
		return nil, t.generation
	}
	data, err := root.ReadFile(name)
	if err != nil {
		return nil, t.generation
	}
	// Record reuse at most once per day without changing the cache key.
	if now.Sub(info.ModTime()) >= cacheInterval {
		_ = root.Chtimes(name, now, now)
	}
	return data, t.generation
}

// Rendering works even when the cache is read-only or the disk is full.
func (t *Thumbs) store(name string, data []byte, generation uint64) {
	t.mu.Lock()
	defer t.mu.Unlock()
	if generation != t.generation || int64(len(data)) > t.limit {
		return
	}
	root, err := os.OpenRoot(t.Dir)
	if err != nil {
		return
	}
	defer root.Close()
	dir := filepath.Dir(name)
	if err := root.Mkdir(dir, 0o700); err != nil && !errors.Is(err, fs.ErrExist) {
		return
	}
	info, err := root.Lstat(dir)
	if err != nil || !info.IsDir() {
		return
	}
	if info, err := root.Lstat(name); err == nil && (info.Size() > 0 || !info.Mode().IsRegular()) {
		return
	}
	tmp := filepath.Join(dir, ".thumb-"+rand.Text())
	f, err := root.OpenFile(tmp, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0o600)
	if err != nil {
		return
	}
	defer root.Remove(tmp)
	_, err = f.Write(data)
	if closeErr := f.Close(); err != nil || closeErr != nil {
		return
	}
	if err := root.Rename(tmp, name); err != nil {
		return
	}
	t.used += int64(len(data))
	if t.used > t.limit {
		_, _ = t.prune(root, time.Now(), false)
	}
}
