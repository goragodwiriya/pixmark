package scan

import (
	"bytes"
	"context"
	"encoding/base64"
	"errors"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"unicode/utf16"
)

// WIA through PowerShell and the WIA scripting objects that come with
// Windows: no COM code here and nothing to install. Values go in through
// the environment, never into the script text.

const wiaList = `$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.Encoding]::UTF8
$dm = New-Object -ComObject WIA.DeviceManager
foreach ($d in $dm.DeviceInfos) {
  if ($d.Type -eq 1) { [Console]::Out.WriteLine($d.DeviceID + "` + "`t" + `" + $d.Properties.Item('Name').Value) }
}`

const wiaScan = `$ErrorActionPreference = 'Stop'
$dm = New-Object -ComObject WIA.DeviceManager
$info = $null
foreach ($d in $dm.DeviceInfos) { if ($d.DeviceID -eq $env:PIXMARK_DEV) { $info = $d } }
if (-not $info) { throw 'scanner not found' }
$dev = $info.Connect()
$item = $dev.Items.Item(1)
function SetProp($id, $v) { try { $item.Properties.Item("$id").Value = $v } catch {} }
function SetMax($id) { try { $p = $item.Properties.Item("$id"); $p.Value = $p.SubTypeMax } catch {} }
$dpi = [int]$env:PIXMARK_DPI
if ($env:PIXMARK_GRAY -eq '1') { SetProp 6146 2 } else { SetProp 6146 1 }
SetProp 6147 $dpi
SetProp 6148 $dpi
SetProp 6149 0
SetProp 6150 0
if ($env:PIXMARK_CARD -eq '1') {
  SetProp 6151 ([int]($env:PIXMARK_CARD_W / 25.4 * $dpi))
  SetProp 6152 ([int]($env:PIXMARK_CARD_H / 25.4 * $dpi))
} else { SetMax 6151; SetMax 6152 }
try { $img = $item.Transfer('{B96B3CAE-0728-11D3-9D7B-0000F81EF32E}') } catch { $img = $item.Transfer() }
if (Test-Path $env:PIXMARK_OUT) { Remove-Item $env:PIXMARK_OUT }
$img.SaveFile($env:PIXMARK_OUT)`

func powershell(ctx context.Context, script string, env ...string) ([]byte, error) {
	u := utf16.Encode([]rune(script))
	b := make([]byte, len(u)*2)
	for i, c := range u {
		b[2*i], b[2*i+1] = byte(c), byte(c>>8)
	}
	cmd := exec.CommandContext(ctx, "powershell", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass",
		"-EncodedCommand", base64.StdEncoding.EncodeToString(b))
	cmd.Env = append(os.Environ(), env...)
	hideWindow(cmd)
	var out, msg bytes.Buffer
	cmd.Stdout, cmd.Stderr = &out, &msg
	if err := cmd.Run(); err != nil {
		text := strings.TrimSpace(msg.String())
		if i := strings.IndexByte(text, '\n'); i > 0 {
			text = strings.TrimSpace(text[:i]) // the message, not the PowerShell trace
		}
		if text == "" {
			text = err.Error()
		}
		return nil, errors.New(text)
	}
	return out.Bytes(), nil
}

func listWIA(ctx context.Context) ([]Device, error) {
	out, err := powershell(ctx, wiaList)
	if err != nil {
		return nil, err
	}
	devices := []Device{}
	for _, line := range strings.Split(string(out), "\n") {
		id, name, ok := strings.Cut(strings.TrimSpace(line), "\t")
		if !ok || id == "" {
			continue
		}
		devices = append(devices, Device{ID: "wia:" + id, Name: strings.TrimSpace(name), Kind: "wia"})
	}
	return devices, nil
}

func scanWIA(ctx context.Context, id string, o Options) (Result, error) {
	dir, err := os.MkdirTemp("", "pixmark-scan")
	if err != nil {
		return Result{}, err
	}
	defer os.RemoveAll(dir)
	out := filepath.Join(dir, "scan.img")
	flag := func(b bool) string {
		if b {
			return "1"
		}
		return "0"
	}
	_, err = powershell(ctx, wiaScan,
		"PIXMARK_DEV="+id, "PIXMARK_DPI="+strconv.Itoa(o.dpi()), "PIXMARK_GRAY="+flag(o.Gray), "PIXMARK_CARD="+flag(o.Card),
		"PIXMARK_CARD_W="+strconv.FormatFloat(cardW, 'f', -1, 64), "PIXMARK_CARD_H="+strconv.FormatFloat(cardH, 'f', -1, 64),
		"PIXMARK_OUT="+out)
	if err != nil {
		return Result{}, err
	}
	data, err := os.ReadFile(out)
	if err != nil {
		return Result{}, err
	}
	return Result{Data: data, Type: http.DetectContentType(data)}, nil
}
