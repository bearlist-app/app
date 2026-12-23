package main

import (
	"bearlist/internal/syncdb"
	"context"
	"encoding/json"
	"github.com/wailsapp/wails/v2/pkg/runtime"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"
)

func due(r syncdb.Item, now time.Time) (string, bool) {
	if r.Kind != "task" || r.Deleted || r.Trash || r.Done || r.Reminder == "" {
		return "", false
	}
	when, e := time.ParseInLocation("2006-01-02 15:04", r.Date+" "+r.Time, now.Location())
	if e != nil {
		return "", false
	}
	mins, e := strconv.Atoi(r.Reminder)
	if e != nil || mins < 0 || mins > 10080 {
		return "", false
	}
	at := when.Add(-time.Duration(mins) * time.Minute)
	return r.ID + "|" + at.Format(time.RFC3339), !now.Before(at) && (now.Sub(at) < 10*time.Minute || r.Persistent && mins == 0)
}
func collect(d syncdb.Doc, now time.Time, seen map[string]int64) []string {
	var lines []string
	add := func(r syncdb.Item) {
		key, active := due(r, now)
		if !active {
			return
		}
		if last := seen[key]; last == 0 || r.Persistent && r.Reminder == "0" && now.Unix()-last >= 300 {
			seen[key] = now.Unix()
			lines = append(lines, r.Time+"  "+r.Title)
		}
	}
	for _, r := range d.Items {
		if r.Done || r.Trash || r.Deleted {
			continue
		}
		if r.Kind == "anniversary" && r.Yearly && len(r.Date) == 10 {
			birthday := r.Date[4:]
			r.Date = now.Format("2006") + birthday
			if _, err := time.Parse("2006-01-02", r.Date); err != nil && birthday == "-02-29" {
				r.Date = now.Format("2006") + "-02-28"
			}
			if r.Date < now.Format("2006-01-02") {
				r.Date = now.AddDate(1, 0, 0).Format("2006") + r.Date[4:]
			}
		}
		if r.Kind == "habit" {
			r.Date = now.Format("2006-01-02")
			for _, date := range r.Days {
				if date == r.Date {
					r.Done = true
					break
				}
			}
		}
		if r.Kind == "habit" || r.Kind == "anniversary" {
			r.Kind = "task"
		}
		if r.Kind != "task" || r.Done {
			continue
		}
		add(r)
		for _, v := range r.Alerts {
			r.Reminder = v
			add(r)
		}
		if r.Persistent {
			r.Reminder = "0"
			add(r)
		}
		for _, s := range r.Steps {
			if s.Done || len(s.Alert) < 16 {
				continue
			}
			add(syncdb.Item{Kind: "task", ID: r.ID + "/" + s.ID, Date: s.Alert[:10], Time: s.Alert[11:16], Reminder: "0", Title: r.Title + " · " + s.Title})
		}
	}
	return lines
}
func (a *App) reminders(ctx context.Context) {
	file := filepath.Join(a.dir, "reminders.json")
	seen := map[string]int64{}
	b, _ := os.ReadFile(file)
	_ = json.Unmarshal(b, &seen)
	if seen == nil {
		seen = map[string]int64{}
	}
	tick := time.NewTicker(10 * time.Second)
	defer tick.Stop()
	var d syncdb.Doc
	var updated time.Time
	for {
		select {
		case <-ctx.Done():
			return
		case <-tick.C:
			path := filepath.Join(a.dir, "data.json")
			info, e := os.Stat(path)
			if e != nil {
				continue
			}
			if !info.ModTime().Equal(updated) {
				localFile.Lock()
				raw, err := os.ReadFile(path)
				localFile.Unlock()
				var next syncdb.Doc
				if err != nil || json.Unmarshal(raw, &next) != nil {
					continue
				}
				d = next
				updated = info.ModTime()
			}
			now := time.Now()
			lines := collect(d, now, seen)
			if len(lines) == 0 {
				continue
			}
			for key, t := range seen {
				if now.Unix()-t > 86400 {
					delete(seen, key)
				}
			}
			encoded, _ := json.Marshal(seen)
			_ = syncdb.Write(file, encoded)
			text := strings.Join(lines, "\n")
			if token, _ := a.service("wechat"); token != "" {
				go func() {
					if a.requireFeature("integrations") != nil {
						return
					}
					if e := push(external, "https://www.pushplus.plus/send", token, text); e != nil {
						runtime.EventsEmit(ctx, "push-error", e.Error())
					}
				}()
			}
			runtime.WindowUnminimise(ctx)
			runtime.WindowShow(ctx)
			_, _ = runtime.MessageDialog(ctx, runtime.MessageDialogOptions{Title: "小熊日程 · 任务提醒", Message: text, Type: runtime.InfoDialog})
		}
	}
}
