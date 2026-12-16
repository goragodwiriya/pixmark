package encode

import (
	"bytes"
	"image"
	"image/color"
	"image/png"
	"testing"

	"github.com/gen2brain/avif"
	"github.com/gen2brain/webp"
)

func pngBytes(t *testing.T, w, h int) []byte {
	t.Helper()
	img := image.NewNRGBA(image.Rect(0, 0, w, h))
	for y := 0; y < h; y++ {
		for x := 0; x < w; x++ {
			img.Set(x, y, color.NRGBA{uint8(x * 4), uint8(y * 4), 128, 255})
		}
	}
	var buf bytes.Buffer
	if err := png.Encode(&buf, img); err != nil {
		t.Fatal(err)
	}
	return buf.Bytes()
}

func TestFromPNGWebP(t *testing.T) {
	out, err := FromPNG(pngBytes(t, 64, 48), "webp", 80)
	if err != nil {
		t.Fatal(err)
	}
	if len(out) < 12 || string(out[:4]) != "RIFF" || string(out[8:12]) != "WEBP" {
		t.Fatalf("not a WebP file: % x", out[:min(12, len(out))])
	}
	cfg, err := webp.DecodeConfig(bytes.NewReader(out))
	if err != nil {
		t.Fatal(err)
	}
	if cfg.Width != 64 || cfg.Height != 48 {
		t.Fatalf("size %dx%d", cfg.Width, cfg.Height)
	}
}

func TestFromPNGAVIF(t *testing.T) {
	out, err := FromPNG(pngBytes(t, 64, 48), "avif", 60)
	if err != nil {
		t.Fatal(err)
	}
	if len(out) < 12 || string(out[4:8]) != "ftyp" {
		t.Fatalf("not an AVIF file: % x", out[:min(12, len(out))])
	}
	cfg, err := avif.DecodeConfig(bytes.NewReader(out))
	if err != nil {
		t.Fatal(err)
	}
	if cfg.Width != 64 || cfg.Height != 48 {
		t.Fatalf("size %dx%d", cfg.Width, cfg.Height)
	}
}

func TestFromPNGRejects(t *testing.T) {
	if _, err := FromPNG([]byte("not a png"), "webp", 80); err == nil {
		t.Fatal("accepted a file that is not a PNG")
	}
	if _, err := FromPNG(pngBytes(t, 4, 4), "gif", 80); err == nil {
		t.Fatal("accepted an unknown format")
	}
	// A quality outside 1-100 falls back to the default instead of failing.
	if _, err := FromPNG(pngBytes(t, 4, 4), "webp", 0); err != nil {
		t.Fatal(err)
	}
}
