package library

import (
	"encoding/binary"
	"image"
	"image/draw"
)

// Orientation reads the EXIF orientation (1-8) from the start of a JPEG file.
// Phone photos are stored sideways with this tag saying how to turn them; the
// webview honours it, so thumbnails must too. Anything unreadable is 1.
func Orientation(head []byte) int {
	if len(head) < 4 || head[0] != 0xFF || head[1] != 0xD8 {
		return 1
	}
	pos := 2
	for pos+4 <= len(head) {
		if head[pos] != 0xFF {
			return 1
		}
		marker := head[pos+1]
		if marker == 0xD8 || (marker >= 0xD0 && marker <= 0xD7) || marker == 0x01 {
			pos += 2
			continue
		}
		if marker == 0xDA || marker == 0xD9 { // image data starts: no EXIF before it
			return 1
		}
		size := int(binary.BigEndian.Uint16(head[pos+2:]))
		if size < 2 {
			return 1
		}
		start, end := pos+4, pos+2+size
		if marker == 0xE1 && end <= len(head) && end-start > 6 && string(head[start:start+6]) == "Exif\x00\x00" {
			return tiffOrientation(head[start+6 : end])
		}
		pos = end
	}
	return 1
}

func tiffOrientation(tiff []byte) int {
	if len(tiff) < 8 {
		return 1
	}
	var order binary.ByteOrder
	switch string(tiff[:2]) {
	case "II":
		order = binary.LittleEndian
	case "MM":
		order = binary.BigEndian
	default:
		return 1
	}
	if order.Uint16(tiff[2:]) != 42 {
		return 1
	}
	ifd := int(order.Uint32(tiff[4:]))
	if ifd < 8 || ifd+2 > len(tiff) {
		return 1
	}
	count := int(order.Uint16(tiff[ifd:]))
	for i := 0; i < count; i++ {
		entry := ifd + 2 + i*12
		if entry+12 > len(tiff) {
			return 1
		}
		if order.Uint16(tiff[entry:]) == 0x0112 {
			value := int(order.Uint16(tiff[entry+8:]))
			if value >= 1 && value <= 8 {
				return value
			}
			return 1
		}
	}
	return 1
}

// Orient turns an image the way its EXIF orientation says.
func Orient(src image.Image, orientation int) image.Image {
	if orientation <= 1 || orientation > 8 {
		return src
	}
	b := src.Bounds()
	w, h := b.Dx(), b.Dy()
	if orientation >= 5 {
		w, h = h, w
	}
	out := image.NewNRGBA(image.Rect(0, 0, w, h))
	sw, sh := b.Dx(), b.Dy()
	// Work from an NRGBA copy so the per-pixel loop avoids the interface call.
	in, ok := src.(*image.NRGBA)
	if !ok {
		in = image.NewNRGBA(image.Rect(0, 0, sw, sh))
		draw.Draw(in, in.Bounds(), src, b.Min, draw.Src)
	}
	for y := 0; y < sh; y++ {
		for x := 0; x < sw; x++ {
			var dx, dy int
			switch orientation {
			case 2: // mirrored
				dx, dy = sw-1-x, y
			case 3: // 180
				dx, dy = sw-1-x, sh-1-y
			case 4: // mirrored vertically
				dx, dy = x, sh-1-y
			case 5: // transposed
				dx, dy = y, x
			case 6: // 90 clockwise
				dx, dy = sh-1-y, x
			case 7: // transverse
				dx, dy = sh-1-y, sw-1-x
			case 8: // 90 counter-clockwise
				dx, dy = y, sw-1-x
			}
			si := in.PixOffset(x+in.Rect.Min.X, y+in.Rect.Min.Y)
			di := out.PixOffset(dx, dy)
			copy(out.Pix[di:di+4], in.Pix[si:si+4])
		}
	}
	return out
}
