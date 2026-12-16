// Package encode turns the finished picture into the file format the user
// chose. The page renders JPEG and PNG itself; WebKitGTK cannot write WebP or
// AVIF (its canvas falls back to PNG), so for those the page sends a PNG and
// it is re-encoded here.
package encode

import (
	"bytes"
	"errors"
	"fmt"
	"image"
	"image/draw"
	"image/png"

	"github.com/gen2brain/avif"
	"github.com/gen2brain/webp"
)

// maxPixels guards the decoder: nothing the page renders is near this.
const maxPixels = 200_000_000

// FromPNG re-encodes a PNG as "webp" or "avif". quality is 1-100; 100 means
// lossless for WebP.
func FromPNG(data []byte, format string, quality int) ([]byte, error) {
	cfg, err := png.DecodeConfig(bytes.NewReader(data))
	if err != nil {
		return nil, fmt.Errorf("encode: not a PNG: %w", err)
	}
	if cfg.Width <= 0 || cfg.Height <= 0 || cfg.Width*cfg.Height > maxPixels {
		return nil, errors.New("encode: image too large")
	}
	src, err := png.Decode(bytes.NewReader(data))
	if err != nil {
		return nil, err
	}
	if quality < 1 || quality > 100 {
		quality = 85
	}
	var out bytes.Buffer
	switch format {
	case "webp":
		err = webp.Encode(&out, toNRGBA(src), webp.Options{Quality: quality, Lossless: quality >= 100, Method: 4, Exact: false})
	case "avif":
		err = avif.Encode(&out, toNRGBA(src), avif.Options{Quality: quality, QualityAlpha: quality, Speed: 8})
	default:
		return nil, fmt.Errorf("encode: unknown format %q", format)
	}
	if err != nil {
		return nil, err
	}
	return out.Bytes(), nil
}

func toNRGBA(src image.Image) *image.NRGBA {
	if n, ok := src.(*image.NRGBA); ok {
		return n
	}
	b := src.Bounds()
	out := image.NewNRGBA(image.Rect(0, 0, b.Dx(), b.Dy()))
	draw.Draw(out, out.Bounds(), src, b.Min, draw.Src)
	return out
}
