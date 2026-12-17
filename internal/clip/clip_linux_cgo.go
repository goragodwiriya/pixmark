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

// Reading: GTK is asked on its main loop; the calling thread waits.
typedef struct {
	GMutex m; GCond c;
	gboolean done, abandoned;
	gchar *png; gsize len;
	gchar **uris;
} readJob;

static void read_job_free(readJob *job) {
	g_free(job->png);
	g_strfreev(job->uris);
	g_mutex_clear(&job->m);
	g_cond_clear(&job->c);
	g_free(job);
}

static gboolean clip_read_main(gpointer user) {
	readJob *job = (readJob *)user;
	GtkClipboard *cb = gtk_clipboard_get(GDK_SELECTION_CLIPBOARD);
	gchar *png = NULL; gsize len = 0; gchar **uris = NULL;
	GdkPixbuf *pix = gtk_clipboard_wait_for_image(cb);
	if (pix) {
		if (!gdk_pixbuf_save_to_buffer(pix, &png, &len, "png", NULL, NULL)) { png = NULL; len = 0; }
		g_object_unref(pix);
	}
	if (!png) uris = gtk_clipboard_wait_for_uris(cb);
	g_mutex_lock(&job->m);
	job->png = png; job->len = len; job->uris = uris; job->done = TRUE;
	gboolean abandoned = job->abandoned;
	g_cond_signal(&job->c);
	g_mutex_unlock(&job->m);
	if (abandoned) read_job_free(job);
	return G_SOURCE_REMOVE;
}

static readJob *clip_read(void) {
	readJob *job = g_new0(readJob, 1);
	g_mutex_init(&job->m);
	g_cond_init(&job->c);
	if (g_main_context_is_owner(g_main_context_default())) {
		clip_read_main(job);
		return job;
	}
	g_idle_add(clip_read_main, job);
	gint64 until = g_get_monotonic_time() + 5 * G_TIME_SPAN_SECOND;
	g_mutex_lock(&job->m);
	while (!job->done) {
		if (!g_cond_wait_until(&job->c, &job->m, until)) break;
	}
	if (!job->done) {
		job->abandoned = TRUE; // the main loop frees it when it gets there
		g_mutex_unlock(&job->m);
		return NULL;
	}
	g_mutex_unlock(&job->m);
	return job;
}

static int clip_uri_count(readJob *job) { return job->uris ? g_strv_length(job->uris) : 0; }
static const char *clip_uri(readJob *job, int i) { return job->uris[i]; }
*/
import "C"

import (
	"errors"
	"strings"
	"unsafe"
)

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

// Read asks GTK for a picture, or for copied files, on the clipboard.
// Without a GTK main loop (--serve) the command-line tools are used.
func Read(gui bool) (Content, error) {
	if !gui {
		return commandLineRead()
	}
	job := C.clip_read()
	if job == nil {
		return Content{}, errors.New("clipboard: no answer")
	}
	defer C.read_job_free(job)
	var c Content
	if job.png != nil && job.len > 0 {
		c.PNG = C.GoBytes(unsafe.Pointer(job.png), C.int(job.len))
		return c, nil
	}
	var uris []string
	for i := 0; i < int(C.clip_uri_count(job)); i++ {
		uris = append(uris, C.GoString(C.clip_uri(job, C.int(i))))
	}
	c.Paths = pathsFromURIs(strings.Join(uris, "\n"))
	return c, nil
}
