//go:build windows

package clip

import (
	"os/exec"
	"strings"
	"syscall"
)

// CopyPNG sets the clipboard through PowerShell and System.Windows.Forms.
// The PNG is set as both a bitmap (for most apps) and "PNG" (keeps alpha).
func CopyPNG(data []byte, gui bool) error {
	return viaTempFile(data, func(path string) error {
		quoted := "'" + strings.ReplaceAll(path, "'", "''") + "'"
		script := "Add-Type -AssemblyName System.Windows.Forms; Add-Type -AssemblyName System.Drawing;" +
			"$bytes=[IO.File]::ReadAllBytes(" + quoted + ");" +
			"$ms=New-Object IO.MemoryStream(,$bytes);" +
			"$img=[Drawing.Image]::FromStream($ms);" +
			"$obj=New-Object Windows.Forms.DataObject;" +
			"$obj.SetImage($img);" +
			"$obj.SetData('PNG',(New-Object IO.MemoryStream(,$bytes)));" +
			"[Windows.Forms.Clipboard]::SetDataObject($obj,$true)"
		cmd := exec.Command("powershell", "-NoProfile", "-NonInteractive", "-STA", "-Command", script)
		cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true}
		return cmd.Run()
	})
}
