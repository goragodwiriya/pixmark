//go:build linux && !cgo

package clip

// CopyPNG uses wl-copy or xclip when the build has no cgo.
func CopyPNG(data []byte, gui bool) error { return commandLine(data) }
