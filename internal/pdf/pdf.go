// Package pdf wraps one JPEG in a one-page PDF. The JPEG is embedded as it
// is (DCTDecode), so the PDF is no bigger than the picture and loses nothing.
package pdf

import (
	"bytes"
	"errors"
	"fmt"
	"image/color"
	"image/jpeg"
)

// Page layouts.
const (
	PageImage  = "image"   // the page is the picture
	PageA4     = "a4"      // the picture fits an A4 page with margins
	PageA4Card = "a4-card" // the picture at Thai ID card size (85.6 mm long side) on A4
)

const (
	mm       = 72.0 / 25.4
	a4W      = 210 * mm
	a4H      = 297 * mm
	margin   = 15 * mm
	cardLong = 85.6 * mm
)

// FromJPEG builds the PDF.
func FromJPEG(data []byte, page string) ([]byte, error) {
	cfg, err := jpeg.DecodeConfig(bytes.NewReader(data))
	if err != nil {
		return nil, fmt.Errorf("pdf: not a JPEG: %w", err)
	}
	if cfg.Width <= 0 || cfg.Height <= 0 {
		return nil, errors.New("pdf: empty image")
	}
	space := "/DeviceRGB"
	switch cfg.ColorModel {
	case color.GrayModel:
		space = "/DeviceGray"
	case color.CMYKModel:
		space = "/DeviceCMYK"
	}

	iw, ih := float64(cfg.Width), float64(cfg.Height)
	var pw, ph, dw, dh, x, y float64
	switch page {
	case PageA4, PageA4Card:
		pw, ph = a4W, a4H
		if page == PageA4Card {
			if iw >= ih {
				dw, dh = cardLong, cardLong*ih/iw
			} else {
				dh, dw = cardLong, cardLong*iw/ih
			}
		}
		maxW, maxH := pw-2*margin, ph-2*margin
		if dw == 0 || dw > maxW || dh > maxH {
			scale := min(maxW/iw, maxH/ih)
			dw, dh = iw*scale, ih*scale
		}
		x = (pw - dw) / 2
		y = ph - margin - dh // top of the page, like a photocopy
		if page == PageA4 {
			y = (ph - dh) / 2
		}
	default:
		// 96 pixels to the inch, the size the picture has on screen.
		pw, ph = iw*72/96, ih*72/96
		dw, dh = pw, ph
	}

	content := fmt.Sprintf("q %.3f 0 0 %.3f %.3f %.3f cm /Im0 Do Q", dw, dh, x, y)

	var out bytes.Buffer
	offsets := make([]int, 0, 5)
	obj := func(body string, stream []byte) {
		offsets = append(offsets, out.Len())
		fmt.Fprintf(&out, "%d 0 obj\n%s", len(offsets), body)
		if stream != nil {
			out.WriteString("\nstream\n")
			out.Write(stream)
			out.WriteString("\nendstream")
		}
		out.WriteString("\nendobj\n")
	}

	out.WriteString("%PDF-1.4\n%\xE2\xE3\xCF\xD3\n")
	obj("<< /Type /Catalog /Pages 2 0 R >>", nil)
	obj("<< /Type /Pages /Kids [3 0 R] /Count 1 >>", nil)
	obj(fmt.Sprintf("<< /Type /Page /Parent 2 0 R /MediaBox [0 0 %.3f %.3f] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>", pw, ph), nil)
	obj(fmt.Sprintf("<< /Type /XObject /Subtype /Image /Width %d /Height %d /ColorSpace %s /BitsPerComponent 8 /Filter /DCTDecode /Length %d >>",
		cfg.Width, cfg.Height, space, len(data)), data)
	obj(fmt.Sprintf("<< /Length %d >>", len(content)), []byte(content))

	xref := out.Len()
	fmt.Fprintf(&out, "xref\n0 %d\n0000000000 65535 f \n", len(offsets)+1)
	for _, off := range offsets {
		fmt.Fprintf(&out, "%010d 00000 n \n", off)
	}
	fmt.Fprintf(&out, "trailer\n<< /Size %d /Root 1 0 R >>\nstartxref\n%d\n%%%%EOF\n", len(offsets)+1, xref)
	return out.Bytes(), nil
}
