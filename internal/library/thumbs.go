package library

import (
	"bytes"
	"crypto/sha1"
	"encoding/hex"
	"errors"
	"fmt"
	"image"
	"image/jpeg"
	"image/png"
	"io"
	"os"
	"path/filepath"
	"runtime"
	"sync"
	"time"

	_ "image/gif"

	"golang.org/x/image/draw"

	_ "github.com/gen2brain/avif"
	_ "golang.org/x/image/bmp"
	_ "golang.org/x/image/webp"

	"github.com/goragodwiriya/pixmark/internal/project"
)

// maxPixels refuses to decode anything bigger than this (about 100 MP), so a
// huge or hostile file cannot exhaust memory while making a thumbnail.
const maxPixels = 100_000_000

// Thumbs makes thumbnails on demand and keeps them in a cache folder. The
// cache key includes the file's size and modification time, so an edited
// file gets a new thumbnail. See cache.go for expiry and size limits.
type Thumbs struct {
	Dir         string
	gate        chan struct{}
	mu          sync.Mutex
	limit, used int64
	lastScan    time.Time
	generation  uint64
}

// NewThumbs uses <user cache dir>/<app>/thumbs when dir is "".
func NewThumbs(dir, app string) (*Thumbs, error) {
	if dir == "" {
		base, err := os.UserCacheDir()
		if err != nil {
			return nil, err
		}
		dir = filepath.Join(base, app, "thumbs")
	}
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return nil, err
	}
	return &Thumbs{Dir: dir, limit: 256 << 20, gate: make(chan struct{}, max(1, runtime.NumCPU()))}, nil
}

// Get returns a thumbnail no larger than size×size, and its content type.
func (t *Thumbs) Get(path string, size int) ([]byte, string, error) {
	if size < 32 || size > 1024 {
		size = 256
	}
	info, err := os.Stat(path)
	if err != nil {
		return nil, "", err
	}
	if info.IsDir() {
		return nil, "", errors.New("not a file")
	}
	contentType := ContentType(path)
	if contentType == "" && !project.Is(path) {
		return nil, "", errors.New("not an image")
	}
	outType := "image/png" // keeps transparency (signatures)
	if contentType == "image/jpeg" {
		outType = "image/jpeg"
	}
	sum := sha1.Sum([]byte(fmt.Sprintf("%s|%d|%d|%d", path, info.Size(), info.ModTime().UnixNano(), size)))
	key := hex.EncodeToString(sum[:])
	name := filepath.Join(key[:2], key)
	data, generation := t.cached(name)
	if len(data) > 0 {
		return data, outType, nil
	}

	t.gate <- struct{}{}
	data, err = render(path, size, outType)
	<-t.gate
	if err != nil {
		return nil, "", err
	}
	t.store(name, data, generation)
	return data, outType, nil
}

func render(path string, size int, outType string) ([]byte, error) {
	var f io.ReadSeeker
	if project.Is(path) {
		// A work file carries a small picture of itself.
		preview, err := project.Preview(path)
		if err != nil {
			return nil, err
		}
		f = bytes.NewReader(preview)
	} else {
		file, err := os.Open(path)
		if err != nil {
			return nil, err
		}
		defer file.Close()
		f = file
	}

	cfg, _, err := image.DecodeConfig(f)
	if err != nil {
		return nil, err
	}
	if cfg.Width <= 0 || cfg.Height <= 0 || cfg.Width*cfg.Height > maxPixels {
		return nil, fmt.Errorf("image too large: %dx%d", cfg.Width, cfg.Height)
	}
	if _, err := f.Seek(0, io.SeekStart); err != nil {
		return nil, err
	}
	head := make([]byte, 128*1024)
	n, _ := io.ReadFull(f, head)
	orientation := Orientation(head[:n])
	if _, err := f.Seek(0, io.SeekStart); err != nil {
		return nil, err
	}
	src, _, err := image.Decode(f)
	if err != nil {
		return nil, err
	}
	src = Orient(src, orientation)

	thumb := Scale(src, size)
	var out bytes.Buffer
	if outType == "image/jpeg" {
		err = jpeg.Encode(&out, thumb, &jpeg.Options{Quality: 82})
	} else {
		err = (&png.Encoder{CompressionLevel: png.BestSpeed}).Encode(&out, thumb)
	}
	return out.Bytes(), err
}

// Scale fits an image inside size×size without enlarging it. Big photos are
// first halved with a cheap filter, then finished with Catmull-Rom, which is
// both fast and free of the shimmer a single cheap pass leaves.
func Scale(src image.Image, size int) image.Image {
	b := src.Bounds()
	w, h := b.Dx(), b.Dy()
	if w <= size && h <= size {
		return src
	}
	ratio := float64(size) / float64(max(w, h))
	tw, th := max(1, int(float64(w)*ratio+0.5)), max(1, int(float64(h)*ratio+0.5))

	cur := src
	for cur.Bounds().Dx() > tw*3 && cur.Bounds().Dy() > th*3 {
		cb := cur.Bounds()
		half := image.NewNRGBA(image.Rect(0, 0, cb.Dx()/2, cb.Dy()/2))
		draw.ApproxBiLinear.Scale(half, half.Bounds(), cur, cb, draw.Src, nil)
		cur = half
	}
	dst := image.NewNRGBA(image.Rect(0, 0, tw, th))
	draw.CatmullRom.Scale(dst, dst.Bounds(), cur, cur.Bounds(), draw.Src, nil)
	return dst
}
