package main

import (
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"sort"
	"strings"
	"testing"
	"time"
)

// fakeOpenRouter answers like the API and records the last request body.
func fakeOpenRouter(t *testing.T, handle func(w http.ResponseWriter, r *http.Request, body map[string]any)) {
	t.Helper()
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var body map[string]any
		if r.Body != nil {
			data, _ := io.ReadAll(r.Body)
			_ = json.Unmarshal(data, &body)
		}
		handle(w, r, body)
	}))
	t.Cleanup(srv.Close)
	t.Setenv("PIXMARK_OPENROUTER_URL", srv.URL)
	resetModelCache()
	t.Cleanup(resetModelCache)
}

func resetModelCache() {
	openRouter.mu.Lock()
	openRouter.models = map[string][]orModel{}
	openRouter.cachedAt = map[string]time.Time{}
	openRouter.mu.Unlock()
}

func TestOpenRouterKeyStaysHere(t *testing.T) {
	app := newTestApp(t)
	st, err := app.orSave(args{"key": "sk-or-v1-0123456789abcdef", "consent": true})
	if err != nil {
		t.Fatal(err)
	}
	m := st.(map[string]any)
	if m["hasKey"] != true || m["consent"] != true || m["keyHint"] != "sk-or-v1…cdef" {
		t.Fatalf("status %v", m)
	}
	for _, v := range m {
		if s, ok := v.(string); ok && strings.Contains(s, "0123456789") {
			t.Fatal("status shows the key")
		}
	}
	info, err := os.Stat(app.orFile())
	if err != nil {
		t.Fatal(err)
	}
	if info.Mode().Perm() != 0o600 {
		t.Fatalf("key file mode %v", info.Mode().Perm())
	}
	if _, err := app.orSave(args{"key": "has space"}); errKey(err) != "err.ai_key" {
		t.Fatalf("bad key accepted: %v", err)
	}
	if _, err := app.orSave(args{"imageModel": "../../etc"}); errKey(err) != "err.bad_request" {
		t.Fatalf("bad model accepted: %v", err)
	}
	st, _ = app.orSave(args{"clearKey": true})
	if st.(map[string]any)["hasKey"] != false {
		t.Fatal("key not cleared")
	}
}

func TestOpenRouterAsksFirst(t *testing.T) {
	app := newTestApp(t)
	called := false
	fakeOpenRouter(t, func(w http.ResponseWriter, r *http.Request, body map[string]any) { called = true })
	if _, err := app.orImage(args{"prompt": "x"}); errKey(err) != "err.ai_no_key" {
		t.Fatalf("no key: %v", err)
	}
	_, _ = app.orSave(args{"key": "sk-or-v1-0123456789abcdef"})
	if _, err := app.orImage(args{"prompt": "x"}); errKey(err) != "err.ai_no_consent" {
		t.Fatalf("no consent: %v", err)
	}
	if called {
		t.Fatal("a request went out before the user agreed")
	}
}

func TestOpenRouterImage(t *testing.T) {
	app := newTestApp(t)
	_, _ = app.orSave(args{"key": "sk-or-v1-0123456789abcdef", "consent": true})
	fakeOpenRouter(t, func(w http.ResponseWriter, r *http.Request, body map[string]any) {
		if r.URL.Path == "/images/models" {
			w.WriteHeader(http.StatusServiceUnavailable) // list unavailable: the request goes as asked
			return
		}
		if r.URL.Path != "/images" || r.Header.Get("Authorization") != "Bearer sk-or-v1-0123456789abcdef" {
			t.Errorf("request %s %q", r.URL.Path, r.Header.Get("Authorization"))
		}
		refs, _ := body["input_references"].([]any)
		ref, _ := refs[0].(map[string]any)
		u, _ := ref["image_url"].(map[string]any)["url"].(string)
		if body["model"] != "recraft/remove-background" || body["aspect_ratio"] != "4:3" || !strings.HasPrefix(u, "data:image/jpeg;base64,AAAA") {
			t.Errorf("body %v", body)
		}
		_, _ = w.Write([]byte(`{"created":1,"data":[{"b64_json":"iVBORw0KGgo=","media_type":"image/png"}],"usage":{"cost":0.04}}`))
	})
	res, err := app.orImage(args{"model": "recraft/remove-background", "prompt": "cut", "image": "AAAA", "mime": "image/jpeg", "aspect_ratio": "4:3"})
	if err != nil {
		t.Fatal(err)
	}
	m := res.(map[string]any)
	if m["data"] != "iVBORw0KGgo=" || m["mime"] != "image/png" || m["cost"] != 0.04 {
		t.Fatalf("reply %v", m)
	}
	if _, err := app.orImage(args{"image": "AAAA", "mime": "text/html"}); errKey(err) != "err.bad_request" {
		t.Fatalf("odd mime accepted: %v", err)
	}
}

// Each model gets only the fields it takes (a real 400 from OpenRouter:
// "Recraft background removal takes no prompt; send only the image").
func TestOpenRouterImageFitsTheModel(t *testing.T) {
	app := newTestApp(t)
	_, _ = app.orSave(args{"key": "sk-or-v1-0123456789abcdef", "consent": true})
	var got map[string]any
	fakeOpenRouter(t, func(w http.ResponseWriter, r *http.Request, body map[string]any) {
		if r.URL.Path == "/images/models" {
			_, _ = w.Write([]byte(`{"data":[
			 {"id":"recraft/remove-background","architecture":{"input_modalities":["image"]},
			  "supported_parameters":{"n":{"type":"range","min":1,"max":1},"input_references":{"type":"range","min":1,"max":1}}},
			 {"id":"google/gemini-3.1-flash-image","architecture":{"input_modalities":["image","text"]},
			  "supported_parameters":{"aspect_ratio":{"type":"enum","values":["3:2"]},"resolution":{"type":"enum","values":["2K"]},
			   "n":{"type":"range","min":1,"max":1},"input_references":{"type":"range","min":0,"max":14}}},
			 {"id":"krea/k3-edit","architecture":{"input_modalities":["text","image"]},
			  "supported_parameters":{"input_references":{"type":"range","min":0,"max":1}}}]}`))
			return
		}
		got = body
		_, _ = w.Write([]byte(`{"data":[{"b64_json":"iVBORw0KGgo="}]}`))
	})
	ask := args{"prompt": "do it", "image": "AAAA", "mime": "image/png", "aspect_ratio": "3:2", "resolution": "2K", "background": "transparent"}
	for model, want := range map[string][]string{
		"recraft/remove-background":     {"input_references", "model", "n"},
		"google/gemini-3.1-flash-image": {"aspect_ratio", "input_references", "model", "n", "prompt", "resolution"},
		"krea/k3-edit":                  {"input_references", "model", "prompt"},
		"other/not-listed":              {"aspect_ratio", "background", "input_references", "model", "n", "prompt", "resolution"},
	} {
		ask["model"] = model
		if _, err := app.orImage(ask); err != nil {
			t.Fatalf("%s: %v", model, err)
		}
		keys := []string{}
		for k := range got {
			keys = append(keys, k)
		}
		sort.Strings(keys)
		if strings.Join(keys, ",") != strings.Join(want, ",") {
			t.Errorf("%s sent %v, want %v", model, keys, want)
		}
	}
}

func TestOpenRouterText(t *testing.T) {
	app := newTestApp(t)
	_, _ = app.orSave(args{"key": "sk-or-v1-0123456789abcdef", "consent": true})
	fakeOpenRouter(t, func(w http.ResponseWriter, r *http.Request, body map[string]any) {
		if r.URL.Path != "/chat/completions" || body["model"] != orDefaultTextModel {
			t.Errorf("request %s %v", r.URL.Path, body["model"])
		}
		_, _ = w.Write([]byte(`{"choices":[{"message":{"content":[{"type":"text","text":" สำเนาถูกต้อง "}]}}]}`))
	})
	res, err := app.orText(args{"prompt": "read", "image": "AAAA", "mime": "image/png"})
	if err != nil {
		t.Fatal(err)
	}
	if got := res.(map[string]any)["text"]; got != "สำเนาถูกต้อง" {
		t.Fatalf("text %q", got)
	}
}

// Words are agreed to on their own, and go out without a picture.
func TestOpenRouterWordsAlone(t *testing.T) {
	app := newTestApp(t)
	var got map[string]any
	fakeOpenRouter(t, func(w http.ResponseWriter, r *http.Request, body map[string]any) {
		got = body
		_, _ = w.Write([]byte(`{"choices":[{"message":{"content":"ok"}}],"usage":{"cost":0.0004}}`))
	})
	_, _ = app.orSave(args{"key": "sk-or-v1-0123456789abcdef", "consent": true})
	if _, err := app.orText(args{"prompt": "write"}); errKey(err) != "err.ai_no_consent_text" || got != nil {
		t.Fatalf("words sent on the consent for pictures: %v %v", err, got)
	}
	st, _ := app.orSave(args{"consent": false, "consentText": true})
	if m := st.(map[string]any); m["consentText"] != true || m["consent"] != false {
		t.Fatalf("status %v", m)
	}
	res, err := app.orText(args{"prompt": "write"})
	if err != nil {
		t.Fatal(err)
	}
	if m := res.(map[string]any); m["text"] != "ok" || m["cost"] != 0.0004 {
		t.Fatalf("reply %v", m)
	}
	if parts := got["messages"].([]any)[0].(map[string]any)["content"].([]any); len(parts) != 1 {
		t.Fatalf("content %v", parts)
	}
	got = nil
	if _, err := app.orText(args{"prompt": "read", "image": "AAAA", "mime": "image/png"}); errKey(err) != "err.ai_no_consent" || got != nil {
		t.Fatalf("picture sent on the consent for words: %v", err)
	}
	if _, err := app.orText(args{"prompt": strings.Repeat("x", orMaxPrompt+1)}); errKey(err) != "err.bad_request" {
		t.Fatalf("endless prompt accepted: %v", err)
	}
}

func TestOpenRouterErrors(t *testing.T) {
	app := newTestApp(t)
	_, _ = app.orSave(args{"key": "sk-or-v1-0123456789abcdef", "consent": true})
	status := http.StatusUnauthorized
	fakeOpenRouter(t, func(w http.ResponseWriter, r *http.Request, body map[string]any) {
		w.WriteHeader(status)
		_, _ = w.Write([]byte(`{"error":{"message":"nope","code":1}}`))
	})
	for code, key := range map[int]string{401: "err.ai_key", 402: "err.ai_credits", 429: "err.ai_busy", 500: "err.ai_failed"} {
		status = code
		if _, err := app.orImage(args{"prompt": "x"}); errKey(err) != key || !strings.Contains(err.Error(), "nope") {
			t.Errorf("%d: %v", code, err)
		}
	}
}

func TestParseOpenRouterModels(t *testing.T) {
	list, err := parseImageModels([]byte(`{"data":[
		{"id":"a/maker","name":"Maker","supported_parameters":{"aspect_ratio":{"type":"enum","values":["1:1"]}}},
		{"id":"b/editor","name":"Editor","supported_parameters":{"input_references":{"type":"range","min":0,"max":14},
			"aspect_ratio":{"type":"enum","values":["1:1","4:3"]},"background":{"type":"enum","values":["auto","transparent"]}}}]}`))
	if err != nil {
		t.Fatal(err)
	}
	if len(list) != 1 || list[0].ID != "b/editor" || len(list[0].Aspects) != 2 || !list[0].Transparent || list[0].RefsMax != 14 {
		t.Fatalf("image models %+v", list)
	}
	text, err := parseTextModels([]byte(`{"data":[
		{"id":"v/see","name":"See","architecture":{"input_modalities":["text","image"],"output_modalities":["text"]},"pricing":{"prompt":"0.0000003"}},
		{"id":"v/see:batch","architecture":{"input_modalities":["image"],"output_modalities":["text"]}},
		{"id":"t/blind","architecture":{"input_modalities":["text"],"output_modalities":["text"]}}]}`))
	if err != nil {
		t.Fatal(err)
	}
	if len(text) != 1 || text[0].ID != "v/see" || text[0].Price != "$0.3/M" {
		t.Fatalf("text models %+v", text)
	}
}
