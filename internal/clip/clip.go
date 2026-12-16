// Package clip puts a PNG on the system clipboard, so a finished picture can
// be pasted straight into a chat or an e-mail.
package clip

import (
	"errors"
	"os"
	"os/exec"
)

// ErrUnavailable means this system has no way to set an image clipboard.
var ErrUnavailable = errors.New("clipboard: no image clipboard available")

// runWithInput feeds data to a command on stdin.
func runWithInput(data []byte, name string, args ...string) error {
	cmd := exec.Command(name, args...)
	stdin, err := cmd.StdinPipe()
	if err != nil {
		return err
	}
	if err := cmd.Start(); err != nil {
		return err
	}
	if _, err := stdin.Write(data); err != nil {
		stdin.Close()
		_ = cmd.Wait()
		return err
	}
	stdin.Close()
	return cmd.Wait()
}

// viaTempFile writes data to a temporary PNG and passes its path to run.
func viaTempFile(data []byte, run func(path string) error) error {
	f, err := os.CreateTemp("", "img-editor-*.png")
	if err != nil {
		return err
	}
	defer os.Remove(f.Name())
	if _, err := f.Write(data); err != nil {
		f.Close()
		return err
	}
	if err := f.Close(); err != nil {
		return err
	}
	return run(f.Name())
}

// commandLine is the fallback for Linux builds without cgo: wl-copy on
// Wayland, xclip on X11.
func commandLine(data []byte) error {
	if os.Getenv("WAYLAND_DISPLAY") != "" {
		if path, err := exec.LookPath("wl-copy"); err == nil {
			return runWithInput(data, path, "--type", "image/png")
		}
	}
	if path, err := exec.LookPath("xclip"); err == nil {
		return runWithInput(data, path, "-selection", "clipboard", "-t", "image/png", "-i")
	}
	return ErrUnavailable
}
