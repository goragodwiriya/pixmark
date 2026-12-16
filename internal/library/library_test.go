package library

import (
	"bytes"
	"encoding/binary"
	"image"
	"image/color"
	"image/jpeg"
	"image/png"
	"os"
	"path/filepath"
	"testing"
)

func TestContentType(t *testing.T) {
	for name, want := range map[string]string{
		"a.JPG": "image/jpeg", "b.jpeg": "image/jpeg", "c.png": "image/png",
		"d.webp": "image/webp", "e.txt": "", "f": "", "g.svg": "",
	} {
		if got := ContentType(name); got != want {
			t.Errorf("%s: %q, want %q", name, got, want)
		}
	}
}

func TestList(t *testing.T) {
	dir := t.TempDir()
	for _, name := range []string{"b.jpg", "A.png", "note.txt", ".hidden.jpg"} {
		if err := os.WriteFile(filepath.Join(dir, name), []byte("x"), 0o600); err != nil {
			t.Fatal(err)
		}
	}
	for _, name := range []string{"zeta", "Alpha", ".git"} {
		if err := os.Mkdir(filepath.Join(dir, name), 0o700); err != nil {
			t.Fatal(err)
		}
	}
	entries, err := List(dir)
	if err != nil {
		t.Fatal(err)
	}
	var names []string
	for _, e := range entries {
		names = append(names, e.Name)
	}
	want := []string{"Alpha", "zeta", "A.png", "b.jpg"}
	if len(names) != len(want) {
		t.Fatalf("got %v, want %v", names, want)
	}
	for i := range want {
		if names[i] != want[i] {
			t.Fatalf("got %v, want %v", names, want)
		}
	}
	if !entries[0].Dir || entries[2].Dir || entries[2].Path != filepath.Join(dir, "A.png") {
		t.Fatalf("entries: %+v", entries)
	}
}

func TestWithin(t *testing.T) {
	sep := string(os.PathSeparator)
	root := filepath.Join(sep, "home", "me", "cards")
	cases := map[string]bool{
		root:                                       true,
		filepath.Join(root, "a.jpg"):               true,
		filepath.Join(root, "x", "y", "b.jpg"):     true,
		root + sep + ".." + sep + "secret.jpg":     false,
		filepath.Join(sep, "home", "me", "cards2"): false,
		filepath.Join(sep, "home", "me"):           false,
	}
	for path, want := range cases {
		if got := Within(root, path); got != want {
			t.Errorf("Within(%q, %q) = %v, want %v", root, path, got, want)
		}
	}
}

// withExif puts an APP1 EXIF block carrying one orientation tag right after
// the SOI marker of a JPEG.
func withExif(jpg []byte, orientation uint16, order binary.ByteOrder) []byte {
	var tiff bytes.Buffer
	if order == binary.LittleEndian {
		tiff.WriteString("II")
	} else {
		tiff.WriteString("MM")
	}
	_ = binary.Write(&tiff, order, uint16(42))
	_ = binary.Write(&tiff, order, uint32(8))
	_ = binary.Write(&tiff, order, uint16(1)) // one entry
	_ = binary.Write(&tiff, order, uint16(0x0112))
	_ = binary.Write(&tiff, order, uint16(3)) // SHORT
	_ = binary.Write(&tiff, order, uint32(1))
	_ = binary.Write(&tiff, order, orientation)
	_ = binary.Write(&tiff, order, uint16(0))
	_ = binary.Write(&tiff, order, uint32(0)) // no next IFD

	payload := append([]byte("Exif\x00\x00"), tiff.Bytes()...)
	var out bytes.Buffer
	out.Write([]byte{0xFF, 0xD8, 0xFF, 0xE1})
	_ = binary.Write(&out, binary.BigEndian, uint16(len(payload)+2))
	out.Write(payload)
	out.Write(jpg[2:])
	return out.Bytes()
}

func encodeJPEG(t *testing.T, w, h int) []byte {
	t.Helper()
	img := image.NewRGBA(image.Rect(0, 0, w, h))
	for y := 0; y < h; y++ {
		for x := 0; x < w; x++ {
			img.Set(x, y, color.RGBA{uint8(x * 255 / w), uint8(y * 255 / h), 128, 255})
		}
	}
	var buf bytes.Buffer
	if err := jpeg.Encode(&buf, img, nil); err != nil {
		t.Fatal(err)
	}
	return buf.Bytes()
}

func TestOrientation(t *testing.T) {
	plain := encodeJPEG(t, 8, 4)
	if got := Orientation(plain); got != 1 {
		t.Fatalf("no EXIF: %d", got)
	}
	if got := Orientation(withExif(plain, 6, binary.LittleEndian)); got != 6 {
		t.Fatalf("II: %d", got)
	}
	if got := Orientation(withExif(plain, 8, binary.BigEndian)); got != 8 {
		t.Fatalf("MM: %d", got)
	}
	if got := Orientation(withExif(plain, 42, binary.BigEndian)); got != 1 {
		t.Fatalf("out of range: %d", got)
	}
	if got := Orientation([]byte("\x89PNG\r\n")); got != 1 {
		t.Fatalf("PNG: %d", got)
	}
	// Truncated input must not panic.
	full := withExif(plain, 6, binary.LittleEndian)
	for n := 0; n < 40; n++ {
		_ = Orientation(full[:n])
	}
}

func TestOrient(t *testing.T) {
	// 3×2 with a marked top-left and bottom-right.
	src := image.NewNRGBA(image.Rect(0, 0, 3, 2))
	red, blue := color.NRGBA{255, 0, 0, 255}, color.NRGBA{0, 0, 255, 255}
	src.Set(0, 0, red)
	src.Set(2, 1, blue)

	turned := Orient(src, 6) // 90° clockwise
	if b := turned.Bounds(); b.Dx() != 2 || b.Dy() != 3 {
		t.Fatalf("6: size %v", b)
	}
	if turned.At(1, 0) != red || turned.At(0, 2) != blue {
		t.Fatal("6: pixels not turned clockwise")
	}

	flipped := Orient(src, 3) // 180°
	if b := flipped.Bounds(); b.Dx() != 3 || b.Dy() != 2 {
		t.Fatalf("3: size %v", b)
	}
	if flipped.At(2, 1) != red || flipped.At(0, 0) != blue {
		t.Fatal("3: pixels not turned 180°")
	}

	left := Orient(src, 8) // 90° counter-clockwise
	if left.At(0, 2) != red || left.At(1, 0) != blue {
		t.Fatal("8: pixels not turned counter-clockwise")
	}
	if Orient(src, 1) != image.Image(src) {
		t.Fatal("1 must return the image unchanged")
	}
}

func TestScale(t *testing.T) {
	big := image.NewRGBA(image.Rect(0, 0, 1600, 900))
	if b := Scale(big, 256).Bounds(); b.Dx() != 256 || b.Dy() != 144 {
		t.Fatalf("scaled to %v", b)
	}
	small := image.NewRGBA(image.Rect(0, 0, 100, 50))
	if Scale(small, 256) != image.Image(small) {
		t.Fatal("a small image must not be enlarged")
	}
}

func TestThumbs(t *testing.T) {
	dir := t.TempDir()
	thumbs, err := NewThumbs(filepath.Join(dir, "cache"), "test")
	if err != nil {
		t.Fatal(err)
	}

	// A phone photo stored sideways: 400×200 pixels, EXIF says turn it.
	photo := filepath.Join(dir, "phone.jpg")
	if err := os.WriteFile(photo, withExif(encodeJPEG(t, 400, 200), 6, binary.LittleEndian), 0o600); err != nil {
		t.Fatal(err)
	}
	data, ct, err := thumbs.Get(photo, 100)
	if err != nil {
		t.Fatal(err)
	}
	if ct != "image/jpeg" {
		t.Fatalf("content type %q", ct)
	}
	img, err := jpeg.Decode(bytes.NewReader(data))
	if err != nil {
		t.Fatal(err)
	}
	if b := img.Bounds(); b.Dx() != 50 || b.Dy() != 100 {
		t.Fatalf("thumbnail %v, want 50×100 (upright)", b)
	}

	// The second request is served from the cache.
	cached := 0
	_ = filepath.Walk(thumbs.Dir, func(_ string, info os.FileInfo, _ error) error {
		if info != nil && !info.IsDir() {
			cached++
		}
		return nil
	})
	if cached != 1 {
		t.Fatalf("%d cache files, want 1", cached)
	}
	again, _, err := thumbs.Get(photo, 100)
	if err != nil || !bytes.Equal(again, data) {
		t.Fatal("cached thumbnail differs")
	}

	// PNG keeps transparency.
	sig := filepath.Join(dir, "sig.png")
	var buf bytes.Buffer
	_ = png.Encode(&buf, image.NewNRGBA(image.Rect(0, 0, 600, 200)))
	_ = os.WriteFile(sig, buf.Bytes(), 0o600)
	if _, ct, err := thumbs.Get(sig, 256); err != nil || ct != "image/png" {
		t.Fatalf("png thumbnail: %q %v", ct, err)
	}

	if _, _, err := thumbs.Get(filepath.Join(dir, "missing.jpg"), 256); err == nil {
		t.Fatal("missing file gave a thumbnail")
	}
	notImage := filepath.Join(dir, "x.jpg")
	_ = os.WriteFile(notImage, []byte("not a jpeg"), 0o600)
	if _, _, err := thumbs.Get(notImage, 256); err == nil {
		t.Fatal("broken file gave a thumbnail")
	}
}
