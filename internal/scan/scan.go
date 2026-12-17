// Package scan gets a picture from a document scanner, three ways:
//
//   - eSCL (AirScan): network scanners, found over mDNS or by address. Plain
//     HTTP, no driver, on every system.
//   - SANE: on Linux, through the scanimage command (package sane-utils).
//   - WIA: on Windows, through the WIA scripting objects in PowerShell.
//
// A device id carries its way: "escl:<base url>", "sane:<name>", "wia:<id>".
package scan

import (
	"context"
	"errors"
	"runtime"
	"strings"
	"sync"
	"time"
)

// Device is one scanner.
type Device struct {
	ID   string `json:"id"`
	Name string `json:"name"`
	Kind string `json:"kind"` // escl, sane, wia
}

// Options for one scan.
type Options struct {
	DPI  int  // 75–1200; 300 when 0
	Gray bool // greyscale instead of colour
	Card bool // only the corner of the glass where a card lies (90 × 60 mm)
}

// Result is the scanned picture as the scanner sent it (JPEG, PNG or BMP).
type Result struct {
	Data []byte
	Type string
}

// Card area: an ID card (85.6 × 54 mm) with room to spare.
const cardW, cardH = 90, 60

// ErrNotFound means the device is gone.
var ErrNotFound = errors.New("scanner not found")

func (o Options) dpi() int {
	if o.DPI < 75 {
		return 300
	}
	return min(o.DPI, 1200)
}

// List finds the scanners: network ones over mDNS and the system's own, at
// the same time. Notes say why a way found nothing (no scanimage...).
func List(ctx context.Context) (devices []Device, notes []string) {
	var mu sync.Mutex
	var wg sync.WaitGroup
	add := func(d []Device, note string) {
		mu.Lock()
		defer mu.Unlock()
		devices = append(devices, d...)
		if note != "" {
			notes = append(notes, note)
		}
	}
	wg.Add(1)
	go func() {
		defer wg.Done()
		add(discoverESCL(ctx, 2500*time.Millisecond), "")
	}()
	switch runtime.GOOS {
	case "linux", "freebsd":
		wg.Add(1)
		go func() {
			defer wg.Done()
			d, err := listSANE(ctx)
			note := ""
			if err != nil {
				note = "sane"
			}
			add(d, note)
		}()
	case "windows":
		wg.Add(1)
		go func() {
			defer wg.Done()
			d, err := listWIA(ctx)
			note := ""
			if err != nil {
				note = "wia"
			}
			add(d, note)
		}()
	}
	wg.Wait()
	return devices, notes
}

// Scan runs one scan on a device from List or Probe.
func Scan(ctx context.Context, id string, o Options) (Result, error) {
	kind, rest, _ := strings.Cut(id, ":")
	switch kind {
	case "escl":
		return scanESCL(ctx, rest, o)
	case "sane":
		return scanSANE(ctx, rest, o)
	case "wia":
		return scanWIA(ctx, rest, o)
	}
	return Result{}, ErrNotFound
}
