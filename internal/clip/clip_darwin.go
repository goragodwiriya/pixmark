//go:build darwin

package clip

import "os/exec"

// CopyPNG sets the clipboard with AppleScript.
func CopyPNG(data []byte, gui bool) error {
	return viaTempFile(data, func(path string) error {
		script := `set the clipboard to (read (POSIX file "` + path + `") as «class PNGf»)`
		return exec.Command("osascript", "-e", script).Run()
	})
}
