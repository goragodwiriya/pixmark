package library

import (
	"fmt"
	"math"
	"os"
	"strings"

	"github.com/rwcarlsen/goexif/exif"
)

// Meta is what the info panel shows about a photo: the camera's EXIF data,
// read straight from the file. Saved pictures never carry it (the page
// renders fresh pixels), which the panel says too.
type Meta struct {
	Make         string   `json:"make,omitempty"`
	Model        string   `json:"model,omitempty"`
	Lens         string   `json:"lens,omitempty"`
	Taken        string   `json:"taken,omitempty"`
	Exposure     string   `json:"exposure,omitempty"`
	FNumber      string   `json:"fnumber,omitempty"`
	ISO          string   `json:"iso,omitempty"`
	FocalLength  string   `json:"focal,omitempty"`
	Flash        string   `json:"flash,omitempty"`
	Orientation  int      `json:"orientation,omitempty"`
	Software     string   `json:"software,omitempty"`
	Artist       string   `json:"artist,omitempty"`
	Copyright    string   `json:"copyright,omitempty"`
	Latitude     *float64 `json:"lat,omitempty"`
	Longitude    *float64 `json:"lng,omitempty"`
	ColorSpace   string   `json:"colorSpace,omitempty"`
	HasThumbnail bool     `json:"hasThumbnail,omitempty"`
}

// ReadMeta returns the EXIF data of a JPEG (or TIFF-based) file; ok is false
// when the file has none.
func ReadMeta(path string) (Meta, bool, error) {
	f, err := os.Open(path)
	if err != nil {
		return Meta{}, false, err
	}
	defer f.Close()
	x, err := exif.Decode(f)
	if err != nil {
		return Meta{}, false, nil
	}
	var m Meta
	str := func(name exif.FieldName) string {
		tag, err := x.Get(name)
		if err != nil {
			return ""
		}
		s, err := tag.StringVal()
		if err != nil {
			return strings.Trim(tag.String(), `"`)
		}
		return strings.TrimSpace(strings.TrimRight(s, "\x00"))
	}
	rat := func(name exif.FieldName) (float64, bool) {
		tag, err := x.Get(name)
		if err != nil {
			return 0, false
		}
		n, d, err := tag.Rat2(0)
		if err != nil || d == 0 {
			return 0, false
		}
		return float64(n) / float64(d), true
	}
	m.Make = str(exif.Make)
	m.Model = str(exif.Model)
	m.Lens = str(exif.LensModel)
	m.Software = str(exif.Software)
	m.Artist = str(exif.Artist)
	m.Copyright = str(exif.Copyright)
	if t, err := x.DateTime(); err == nil {
		m.Taken = t.Format("2006-01-02 15:04:05")
	}
	if v, ok := rat(exif.ExposureTime); ok && v > 0 {
		if v < 1 {
			m.Exposure = fmt.Sprintf("1/%d s", int(math.Round(1/v)))
		} else {
			m.Exposure = fmt.Sprintf("%.1f s", v)
		}
	}
	if v, ok := rat(exif.FNumber); ok {
		m.FNumber = fmt.Sprintf("f/%.1f", v)
	}
	if v, ok := rat(exif.FocalLength); ok {
		m.FocalLength = fmt.Sprintf("%.0f mm", v)
	}
	if tag, err := x.Get(exif.ISOSpeedRatings); err == nil {
		if n, err := tag.Int(0); err == nil {
			m.ISO = fmt.Sprintf("%d", n)
		}
	}
	if tag, err := x.Get(exif.Flash); err == nil {
		if n, err := tag.Int(0); err == nil {
			if n&1 == 1 {
				m.Flash = "on"
			} else {
				m.Flash = "off"
			}
		}
	}
	if tag, err := x.Get(exif.Orientation); err == nil {
		if n, err := tag.Int(0); err == nil {
			m.Orientation = n
		}
	}
	if tag, err := x.Get(exif.ColorSpace); err == nil {
		if n, err := tag.Int(0); err == nil {
			if n == 1 {
				m.ColorSpace = "sRGB"
			} else {
				m.ColorSpace = "uncalibrated"
			}
		}
	}
	if lat, lng, err := x.LatLong(); err == nil && !math.IsNaN(lat) && !math.IsNaN(lng) {
		m.Latitude, m.Longitude = &lat, &lng
	}
	if _, err := x.JpegThumbnail(); err == nil {
		m.HasThumbnail = true
	}
	return m, true, nil
}
