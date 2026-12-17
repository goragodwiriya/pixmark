//go:build darwin

package clip

import (
	"os"
	"os/exec"
	"strings"
)

// CopyPNG sets the clipboard with AppleScript.
func CopyPNG(data []byte, gui bool) error {
	return viaTempFile(data, func(path string) error {
		script := `set the clipboard to (read (POSIX file "` + path + `") as «class PNGf»)`
		return exec.Command("osascript", "-e", script).Run()
	})
}

// Read gets a picture (as PNG) or a copied file with AppleScript.
func Read(gui bool) (Content, error) {
	f, err := os.CreateTemp("", "pixmark-*.png")
	if err != nil {
		return Content{}, err
	}
	path := f.Name()
	f.Close()
	defer os.Remove(path)
	script := `try
	set d to the clipboard as «class PNGf»
	set f to open for access (POSIX file "` + path + `") with write permission
	set eof f to 0
	write d to f
	close access f
	return "png"
on error
	try
		return "file:" & POSIX path of (the clipboard as «class furl»)
	end try
end try
return ""`
	out, err := exec.Command("osascript", "-e", script).Output()
	if err != nil {
		return Content{}, err
	}
	line := strings.TrimSpace(string(out))
	switch {
	case line == "png":
		b, err := os.ReadFile(path)
		if err != nil {
			return Content{}, err
		}
		return Content{PNG: b}, nil
	case strings.HasPrefix(line, "file:"):
		return Content{Paths: []string{strings.TrimPrefix(line, "file:")}}, nil
	}
	return Content{}, nil
}
