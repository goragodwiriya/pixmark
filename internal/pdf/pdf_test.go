package pdf

import (
	"bytes"
	"image"
	"image/jpeg"
	"regexp"
	"strconv"
	"testing"
)

func jpegOf(t *testing.T, w, h int) []byte {
	t.Helper()
	var buf bytes.Buffer
	if err := jpeg.Encode(&buf, image.NewRGBA(image.Rect(0, 0, w, h)), nil); err != nil {
		t.Fatal(err)
	}
	return buf.Bytes()
}

var (
	mediaBox = regexp.MustCompile(`/MediaBox \[0 0 ([\d.]+) ([\d.]+)\]`)
	placed   = regexp.MustCompile(`q ([\d.]+) 0 0 ([\d.]+) ([\d.]+) ([\d.]+) cm`)
)

func numbers(t *testing.T, re *regexp.Regexp, doc []byte) []float64 {
	t.Helper()
	m := re.FindSubmatch(doc)
	if m == nil {
		t.Fatalf("%s not found", re)
	}
	out := make([]float64, 0, len(m)-1)
	for _, s := range m[1:] {
		f, _ := strconv.ParseFloat(string(s), 64)
		out = append(out, f)
	}
	return out
}

func near(a, b float64) bool { return a-b < 0.01 && b-a < 0.01 }

func TestCardOnA4(t *testing.T) {
	data := jpegOf(t, 1712, 1080)
	doc, err := FromJPEG(data, PageA4Card)
	if err != nil {
		t.Fatal(err)
	}
	if !bytes.HasPrefix(doc, []byte("%PDF-1.4")) || !bytes.HasSuffix(doc, []byte("%%EOF\n")) {
		t.Fatal("not a PDF")
	}
	if !bytes.Contains(doc, data) {
		t.Fatal("the JPEG must be embedded unchanged")
	}
	box := numbers(t, mediaBox, doc)
	if !near(box[0], 595.276) || !near(box[1], 841.890) {
		t.Fatalf("page %v, want A4", box)
	}
	p := numbers(t, placed, doc)
	// 85.6 mm wide, centred, 15 mm from the top.
	if !near(p[0], 242.646) || !near(p[1], 242.646*1080/1712) {
		t.Fatalf("size %v", p)
	}
	if !near(p[2], (595.276-242.646)/2) || !near(p[3]+p[1], 841.890-15*72/25.4) {
		t.Fatalf("position %v", p)
	}
}

func TestPortraitCard(t *testing.T) {
	doc, err := FromJPEG(jpegOf(t, 1080, 1712), PageA4Card)
	if err != nil {
		t.Fatal(err)
	}
	p := numbers(t, placed, doc)
	if !near(p[1], 242.646) || p[0] >= p[1] {
		t.Fatalf("portrait card: %v", p)
	}
}

func TestA4Fits(t *testing.T) {
	doc, err := FromJPEG(jpegOf(t, 4000, 1000), PageA4)
	if err != nil {
		t.Fatal(err)
	}
	p := numbers(t, placed, doc)
	if !near(p[0], 595.276-2*15*72/25.4) {
		t.Fatalf("wide picture must fill the width inside the margins: %v", p)
	}
}

func TestImagePage(t *testing.T) {
	doc, err := FromJPEG(jpegOf(t, 960, 480), PageImage)
	if err != nil {
		t.Fatal(err)
	}
	box := numbers(t, mediaBox, doc)
	if !near(box[0], 720) || !near(box[1], 360) {
		t.Fatalf("page %v, want 720×360 pt", box)
	}
}

func TestNotJPEG(t *testing.T) {
	if _, err := FromJPEG([]byte("\x89PNG\r\n\x1a\n"), PageA4); err == nil {
		t.Fatal("a PNG was accepted")
	}
}

func TestSheet(t *testing.T) {
	data := jpegOf(t, 856, 540)
	doc, err := FromJPEGSheet(data, Sheet{
		W: 210, H: 297,
		Items: [][4]float64{{10, 10, 85.6, 54}, {100, 10, 85.6, 54}},
		Lines: [][4]float64{{10, 2, 10, 7}},
	})
	if err != nil {
		t.Fatal(err)
	}
	if bytes.Count(doc, data) != 1 {
		t.Fatal("the JPEG must be embedded once")
	}
	if n := len(placed.FindAll(doc, -1)); n != 2 {
		t.Fatalf("%d copies, want 2", n)
	}
	p := numbers(t, placed, doc)
	// 10 mm from the left, the top 10 mm below the top of the page.
	if !near(p[0], 85.6*mm) || !near(p[2], 10*mm) || !near(p[3]+p[1], 841.890-10*mm) {
		t.Fatalf("first copy %v", p)
	}
	if !bytes.Contains(doc, []byte(" l S")) {
		t.Fatal("cut marks missing")
	}
	if _, err := FromJPEGSheet(data, Sheet{W: 210, H: 297}); err == nil {
		t.Fatal("an empty sheet must fail")
	}
}
