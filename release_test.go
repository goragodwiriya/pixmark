package main

import (
	"os"
	"regexp"
	"strings"
	"testing"
)

func TestDocumentationUsesLatestRelease(t *testing.T) {
	const releases = "https://github.com/goragodwiriya/pixmark/releases"
	links := regexp.MustCompile(regexp.QuoteMeta(releases) + `[^"[:space:])]*`)
	pinned := regexp.MustCompile(`(?i)(pixmark[_ ]|version |รุ่น |release create v)v?[0-9]+\.[0-9]+\.[0-9]+`)
	for _, file := range []string{"README.md", "docs/index.html", "packaging/pixmark.1", "packaging/pixmark.metainfo.xml"} {
		data, err := os.ReadFile(file)
		if err != nil {
			t.Fatal(err)
		}
		if match := pinned.Find(data); match != nil {
			t.Errorf("%s: pinned Pixmark version %q", file, match)
		}
		matches := links.FindAllString(string(data), -1)
		if (file == "README.md" || file == "docs/index.html") && len(matches) == 0 {
			t.Errorf("%s: missing download link", file)
		}
		for _, link := range matches {
			if link != releases+"/latest" && !strings.HasPrefix(link, releases+"/latest/download/") {
				t.Errorf("%s: use the latest release for %s", file, link)
			}
		}
	}
}
