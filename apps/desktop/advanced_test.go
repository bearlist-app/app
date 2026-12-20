package main

import (
	"bearlist/internal/syncdb"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"
)

func TestMultipleAlerts(t *testing.T) {
	now := time.Date(2030, 2, 6, 8, 0, 0, 0, time.Local)
	r := syncdb.Item{Kind: "task", ID: "meet", Time: "10:00", Date: "2030-02-06", Reminder: "120", Alerts: []string{"60", "30", "15", "0"}, Persistent: true, Steps: []syncdb.Step{{ID: "s", Alert: "2030-02-06T08:10"}}}
	d := syncdb.Doc{Version: 1, Items: []syncdb.Item{r}}
	seen := map[string]int64{}
	for _, n := range []int{0, 10, 60, 90, 105, 120, 125} {
		at := now.Add(time.Duration(n) * time.Minute)
		if len(collect(d, at, seen)) != 1 || len(collect(d, at, seen)) != 0 {
			t.Fatal(n)
		}
	}
	d.Items[0].Done = true
	if len(collect(d, now.Add(130*time.Minute), seen)) > 0 {
		t.Fatal("alert after completion")
	}
}
func TestServiceAdapters(t *testing.T) {
	a := App{dir: t.TempDir()}
	srv := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method == "GET" {
			fmt.Fprint(w, "BEGIN:VCALENDAR\r\nEND:VCALENDAR\r\n")
			return
		}
		var p map[string]string
		if json.NewDecoder(r.Body).Decode(&p) != nil || p["token"] != "local-test" || p["channel"] != "wechat" || p["content"] != "test" {
			t.Error("wrong request")
		}
		fmt.Fprint(w, `{"code":200}`)
	}))
	defer srv.Close()
	before := external
	external = srv.Client()
	defer func() { external = before }()
	if e := push(external, srv.URL, "local-test", "test"); e != nil {
		t.Fatal(e)
	}
	if e := a.SetService("calendar", srv.URL); e != nil {
		t.Fatal(e)
	}
	if data, e := a.CalendarData(); e != nil || data == "" {
		t.Fatal(e)
	}
	if e := a.SetService("calendar", ""); e != nil {
		t.Fatal(e)
	}
	if s := a.Services()["calendar"]; s != "" {
		t.Fatal("calendar still subscribed")
	}
}
