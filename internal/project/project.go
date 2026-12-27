// Package project reads and writes work files (.pixmark): a picture or a
// design with its layers, kept so it can be opened and edited again.
//
// A work file is a ZIP holding
//
//	document.json   what the page wrote: size, settings and layers
//	images/0.png    every picture the document uses, as its original bytes
//	preview.png     a small finished picture, for the library
//
// so it does not depend on any other file. Nothing is ever unpacked to disk.
package project

import (
	"archive/zip"
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"path"
	"path/filepath"
	"regexp"
	"strings"
)

// Ext is the file name extension of a work file.
const Ext = ".pixmark"

const (
	documentName = "document.json"
	previewName  = "preview.png"

	maxDocument = 64 << 20  // freehand strokes can be long
	maxPreview  = 8 << 20   //
	maxTotal    = 512 << 20 // all pictures together, unpacked
	maxImages   = 1000
)

// ErrInvalid means the file is not a work file, or a damaged one.
var ErrInvalid = errors.New("not a Pixmark work file")

// Image is one picture inside a work file.
type Image struct {
	Name string // "images/0.png"
	Data []byte
}

// File is a work file in memory.
type File struct {
	Document json.RawMessage
	Images   []Image
	Preview  []byte // PNG, may be empty
}

var imageName = regexp.MustCompile(`^images/[0-9]{1,6}\.(jpg|jpeg|png|webp|avif|gif|bmp)$`)

// Is reports whether a file name is a work file's.
func Is(name string) bool { return strings.EqualFold(filepath.Ext(name), Ext) }

// Encode builds the ZIP.
func Encode(f File) ([]byte, error) {
	if !isObject(f.Document) || len(f.Images) > maxImages {
		return nil, ErrInvalid
	}
	var out bytes.Buffer
	z := zip.NewWriter(&out)
	add := func(name string, method uint16, data []byte) error {
		w, err := z.CreateHeader(&zip.FileHeader{Name: name, Method: method})
		if err == nil {
			_, err = w.Write(data)
		}
		return err
	}
	if err := add(documentName, zip.Deflate, f.Document); err != nil {
		return nil, err
	}
	if len(f.Preview) > 0 {
		if err := add(previewName, zip.Store, f.Preview); err != nil {
			return nil, err
		}
	}
	seen := map[string]bool{}
	for _, img := range f.Images {
		if !imageName.MatchString(img.Name) || seen[img.Name] {
			return nil, fmt.Errorf("%w: picture name %q", ErrInvalid, img.Name)
		}
		seen[img.Name] = true
		method := zip.Store // already compressed
		if path.Ext(img.Name) == ".bmp" {
			method = zip.Deflate
		}
		if err := add(img.Name, method, img.Data); err != nil {
			return nil, err
		}
	}
	if err := z.Close(); err != nil {
		return nil, err
	}
	return out.Bytes(), nil
}

// Decode reads a whole work file. Unknown entries are skipped.
func Decode(data []byte) (File, error) {
	z, err := zip.NewReader(bytes.NewReader(data), int64(len(data)))
	if err != nil {
		return File{}, ErrInvalid
	}
	var f File
	left := int64(maxTotal)
	seen := map[string]bool{}
	for _, entry := range z.File {
		if seen[entry.Name] {
			return File{}, ErrInvalid
		}
		seen[entry.Name] = true
		switch {
		case entry.Name == documentName:
			if f.Document, err = read(entry, maxDocument); err != nil {
				return File{}, err
			}
		case entry.Name == previewName:
			if f.Preview, err = read(entry, maxPreview); err != nil {
				return File{}, err
			}
		case imageName.MatchString(entry.Name):
			if len(f.Images) >= maxImages {
				return File{}, ErrInvalid
			}
			body, err := read(entry, left)
			if err != nil {
				return File{}, err
			}
			left -= int64(len(body))
			f.Images = append(f.Images, Image{Name: entry.Name, Data: body})
		}
	}
	if !isObject(f.Document) {
		return File{}, ErrInvalid
	}
	return f, nil
}

// Preview reads only the small picture of a work file.
func Preview(file string) ([]byte, error) {
	z, err := zip.OpenReader(file)
	if err != nil {
		return nil, ErrInvalid
	}
	defer z.Close()
	for _, entry := range z.File {
		if entry.Name == previewName {
			return read(entry, maxPreview)
		}
	}
	return nil, ErrInvalid
}

// read unpacks one entry, however big it claims to be, up to limit bytes.
func read(entry *zip.File, limit int64) ([]byte, error) {
	r, err := entry.Open()
	if err != nil {
		return nil, ErrInvalid
	}
	defer r.Close()
	data, err := io.ReadAll(io.LimitReader(r, limit+1))
	if err != nil {
		return nil, ErrInvalid
	}
	if int64(len(data)) > limit {
		return nil, fmt.Errorf("%w: %s is too large", ErrInvalid, entry.Name)
	}
	return data, nil
}

func isObject(raw json.RawMessage) bool {
	raw = bytes.TrimSpace(raw)
	return len(raw) > 0 && raw[0] == '{' && json.Valid(raw)
}
