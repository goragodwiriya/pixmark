package project

import (
	"archive/zip"
	"bytes"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"testing"
)

func zipOf(t *testing.T, names []string, body []byte) []byte {
	t.Helper()
	var out bytes.Buffer
	z := zip.NewWriter(&out)
	for _, name := range names {
		w, err := z.Create(name)
		if err != nil {
			t.Fatal(err)
		}
		_, _ = w.Write(body)
	}
	if err := z.Close(); err != nil {
		t.Fatal(err)
	}
	return out.Bytes()
}

func TestRoundTrip(t *testing.T) {
	in := File{
		Document: json.RawMessage(`{"format":"pixmark","version":1,"layers":[{"text":"สวัสดี"}]}`),
		Images:   []Image{{"images/0.png", []byte("base")}, {"images/1.jpg", []byte("photo")}},
		Preview:  []byte("small"),
	}
	data, err := Encode(in)
	if err != nil {
		t.Fatal(err)
	}
	got, err := Decode(data)
	if err != nil {
		t.Fatal(err)
	}
	if string(got.Document) != string(in.Document) || len(got.Images) != 2 ||
		got.Images[1].Name != "images/1.jpg" || string(got.Images[1].Data) != "photo" || string(got.Preview) != "small" {
		t.Fatalf("changed on the way: %+v", got)
	}
	file := filepath.Join(t.TempDir(), "card.pixmark")
	if err := os.WriteFile(file, data, 0o600); err != nil {
		t.Fatal(err)
	}
	if p, err := Preview(file); err != nil || string(p) != "small" {
		t.Fatalf("preview: %q, %v", p, err)
	}
}

func TestRefusesBadFiles(t *testing.T) {
	doc := []byte(`{}`)
	for name, data := range map[string][]byte{
		"not a zip":       []byte("hello"),
		"empty":           nil,
		"no document":     zipOf(t, []string{"images/0.png"}, doc),
		"not an object":   zipOf(t, []string{"document.json"}, []byte(`[1]`)),
		"not JSON":        zipOf(t, []string{"document.json"}, []byte(`{`)),
		"two of one name": zipOf(t, []string{"document.json", "document.json"}, doc),
	} {
		if _, err := Decode(data); !errors.Is(err, ErrInvalid) {
			t.Errorf("%s: %v", name, err)
		}
	}
	// Entries outside images/ are never handed on.
	f, err := Decode(zipOf(t, []string{"document.json", "../evil.png", "images/../x.png", "images/0.svg", "images/0.png"}, doc))
	if err != nil || len(f.Images) != 1 || f.Images[0].Name != "images/0.png" {
		t.Fatalf("%+v, %v", f, err)
	}
	for _, name := range []string{"../0.png", "images/a.png", "images/0.svg", "document.json"} {
		if _, err := Encode(File{Document: doc, Images: []Image{{name, nil}}}); !errors.Is(err, ErrInvalid) {
			t.Errorf("picture name %q accepted: %v", name, err)
		}
	}
}

func TestReadLimit(t *testing.T) {
	data := zipOf(t, []string{"images/0.png"}, make([]byte, 5000))
	z, err := zip.NewReader(bytes.NewReader(data), int64(len(data)))
	if err != nil {
		t.Fatal(err)
	}
	if _, err := read(z.File[0], 4999); !errors.Is(err, ErrInvalid) {
		t.Fatalf("limit ignored: %v", err)
	}
	if got, err := read(z.File[0], 5000); err != nil || len(got) != 5000 {
		t.Fatalf("%d, %v", len(got), err)
	}
}

func TestIs(t *testing.T) {
	if !Is("/a/การ์ด.pixmark") || !Is("X.PIXMARK") || Is("a.png") || Is("pixmark") {
		t.Fatal("extension check")
	}
}
