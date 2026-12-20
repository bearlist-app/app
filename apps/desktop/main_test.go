package main

import (
	"bearlist/internal/syncdb"
	"bytes"
	"os"
	"path/filepath"
	"testing"
	"time"
)

func TestLocal(t *testing.T) {
	a := App{dir: t.TempDir()}
	data := `{"version":1,"items":[{"id":"1","kind":"task","title":"开会","rev":"1","updated":1,"date":"2026-12-18","time":"10:00","end":"11:00","repeat":"week","reminder":"5"}]}`
	if e := a.Save(data); e != nil {
		t.Fatal(e)
	}
	if a.Save("bad") == nil {
		t.Fatal("invalid write")
	}
	if val, e := a.Load(); e != nil || val != data {
		t.Fatal(val, e)
	}
	d, _ := syncdb.Decode([]byte(data))
	r := d.Items[0]
	now := time.Date(2026, 12, 18, 9, 55, 0, 0, time.Local)
	for _, n := range []int{-1, 0, 9, 10} {
		if _, ok := due(r, now.Add(time.Duration(n)*time.Minute)); ok != (n == 0 || n == 9) {
			t.Fatal(n)
		}
	}
	r.Done = true
	if _, ok := due(r, now); ok {
		t.Fatal("done reminder")
	}
}
func TestCredentialProtection(t *testing.T) {
	a := App{dir: t.TempDir()}
	pass := "example123-test-pass"
	if e := a.Configure("https://example.com/list.json", "demo", pass); e != nil {
		t.Fatal(e)
	}
	data, e := os.ReadFile(filepath.Join(a.dir, "cloud.dat"))
	if e != nil || bytes.Contains(data, []byte(pass)) {
		t.Fatal(e)
	}
	if c, e := a.credentials(); e != nil || c.Password != pass {
		t.Fatal(e)
	}
	if e := a.Configure("", "", ""); e != nil {
		t.Fatal(e)
	}
}
