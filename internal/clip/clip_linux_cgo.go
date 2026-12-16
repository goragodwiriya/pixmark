//go:build linux && cgo

package clip

/*
#cgo pkg-config: gtk+-3.0
#include <gtk/gtk.h>
#include <stdlib.h>
#include <string.h>

typedef struct { guchar *data; gsize len; } clipJob;

// Runs on the GTK main loop: GTK objects may only be touched there.
static gboolean clip_set_png(gpointer user) {
	clipJob *job = (clipJob *)user;
	GError *err = NULL;
	GdkPixbufLoader *loader = gdk_pixbuf_loader_new();
	gboolean written = gdk_pixbuf_loader_write(loader, job->data, job->len, &err);
	gboolean closed = gdk_pixbuf_loader_close(loader, written ? &err : NULL);
	if (written && closed) {
		GdkPixbuf *pix = gdk_pixbuf_loader_get_pixbuf(loader);
		if (pix) {
			GtkClipboard *cb = gtk_clipboard_get(GDK_SELECTION_CLIPBOARD);
			gtk_clipboard_set_image(cb, pix);
			gtk_clipboard_set_can_store(cb, NULL, 0);
		}
	}
	if (err) g_error_free(err);
	g_object_unref(loader);
	free(job->data);
	free(job);
	return G_SOURCE_REMOVE;
}

static void clip_queue_png(const void *data, size_t len) {
	clipJob *job = malloc(sizeof(clipJob));
	job->data = malloc(len);
	memcpy(job->data, data, len);
	job->len = len;
	g_idle_add(clip_set_png, job);
}
*/
import "C"

import "unsafe"

// CopyPNG hands the picture to GTK's clipboard (works on X11 and Wayland).
// GUI tells whether a GTK main loop is running; without one (the --serve
// mode) the command-line tools are tried instead.
func CopyPNG(data []byte, gui bool) error {
	if len(data) == 0 {
		return ErrUnavailable
	}
	if !gui {
		return commandLine(data)
	}
	C.clip_queue_png(unsafe.Pointer(&data[0]), C.size_t(len(data)))
	return nil
}
