//go:build windows

package clip

import (
	"os"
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

// Read gets a picture (PNG data, else a bitmap) or copied files through
// PowerShell. The picture is written to a temporary file; file paths come
// back on stdout, one per line.
func Read(gui bool) (Content, error) {
	f, err := os.CreateTemp("", "pixmark-*.png")
	if err != nil {
		return Content{}, err
	}
	path := f.Name()
	f.Close()
	defer os.Remove(path)
	quoted := "'" + strings.ReplaceAll(path, "'", "''") + "'"
	script := "[Console]::OutputEncoding=[Text.Encoding]::UTF8;" +
		"Add-Type -AssemblyName System.Windows.Forms; Add-Type -AssemblyName System.Drawing;" +
		"$c=[Windows.Forms.Clipboard];" +
		"if($c::ContainsData('PNG')){$s=$c::GetData('PNG');$m=New-Object IO.MemoryStream;$s.CopyTo($m);[IO.File]::WriteAllBytes(" + quoted + ",$m.ToArray());'png'}" +
		"elseif($c::ContainsImage()){$c::GetImage().Save(" + quoted + ",[Drawing.Imaging.ImageFormat]::Png);'png'}" +
		"elseif($c::ContainsFileDropList()){foreach($p in $c::GetFileDropList()){'file:'+$p}}"
	cmd := exec.Command("powershell", "-NoProfile", "-NonInteractive", "-STA", "-Command", script)
	cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true}
	out, err := cmd.Output()
	if err != nil {
		return Content{}, err
	}
	var c Content
	for _, line := range strings.Split(string(out), "\n") {
		line = strings.TrimSpace(line)
		switch {
		case line == "png":
			b, err := os.ReadFile(path)
			if err != nil {
				return Content{}, err
			}
			c.PNG = b
			return c, nil
		case strings.HasPrefix(line, "file:"):
			c.Paths = append(c.Paths, strings.TrimPrefix(line, "file:"))
		}
	}
	return c, nil
}
