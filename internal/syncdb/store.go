package syncdb

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"time"
)

const Limit = 256 << 20

type Comment struct {
	ID     string `json:"id"`
	Author string `json:"author"`
	Text   string `json:"text"`
	At     int64  `json:"at"`
}
type Event struct {
	At     int64  `json:"at"`
	Text   string `json:"text"`
	Author string `json:"author"`
}
type Attachment struct {
	ID   string `json:"id"`
	Name string `json:"name"`
	Data string `json:"data"`
	Size int64  `json:"size"`
}

type Step struct {
	Alert string `json:"alert,omitempty"`
	ID    string `json:"id"`
	Title string `json:"title"`
	Done  bool   `json:"done"`
}
type Item struct {
	EndDate     string       `json:"endDate,omitempty"`
	Stage       string       `json:"stage,omitempty"`
	Quadrant    int          `json:"quadrant,omitempty"`
	CompletedAt int64        `json:"completedAt,omitempty"`
	Assignee    string       `json:"assignee,omitempty"`
	Comments    []Comment    `json:"comments,omitempty"`
	History     []Event      `json:"history,omitempty"`
	Parent      string       `json:"parent,omitempty"`
	IsNote      bool         `json:"isNote,omitempty"`
	Days        []string     `json:"days,omitempty"`
	Alerts      []string     `json:"alerts,omitempty"`
	Persistent  bool         `json:"persistent,omitempty"`
	Files       []Attachment `json:"files,omitempty"`
	Yearly      bool         `json:"yearly,omitempty"`
	Anchor      int          `json:"anchor,omitempty"`
	Source      string       `json:"source,omitempty"`
	ID          string       `json:"id"`
	Kind        string       `json:"kind"`
	Title       string       `json:"title"`
	Updated     int64        `json:"updated"`
	Rev         string       `json:"rev"`
	Created     int64        `json:"created"`
	Color       string       `json:"color,omitempty"`
	List        string       `json:"list,omitempty"`
	Date        string       `json:"date,omitempty"`
	Time        string       `json:"time,omitempty"`
	End         string       `json:"end,omitempty"`
	Repeat      string       `json:"repeat,omitempty"`
	Reminder    string       `json:"reminder,omitempty"`
	Priority    int          `json:"priority,omitempty"`
	Note        string       `json:"note,omitempty"`
	Tag         string       `json:"tag,omitempty"`
	Steps       []Step       `json:"steps,omitempty"`
	Done        bool         `json:"done,omitempty"`
	Trash       bool         `json:"trash,omitempty"`
	Deleted     bool         `json:"deleted,omitempty"`
	Demo        bool         `json:"demo,omitempty"`
}
type Doc struct {
	Version int    `json:"version"`
	Items   []Item `json:"items"`
}

func Decode(b []byte) (Doc, error) {
	var d Doc
	bad := fmt.Errorf("数据格式或版本无效，已中止操作")
	if len(b) > Limit {
		return d, fmt.Errorf("数据超过 256 MiB 限制")
	}
	dec := json.NewDecoder(strings.NewReader(string(b)))
	dec.DisallowUnknownFields()
	if !json.Valid(b) || dec.Decode(&d) != nil || d.Version != 1 || d.Items == nil {
		return d, bad
	}
	ids := map[string]bool{}
	for _, r := range d.Items {
		switch r.Kind {
		case "list", "task", "habit", "anniversary", "filter", "template":
		default:
			return d, bad
		}
		if r.ID == "" || ids[r.ID] || r.Updated < 1 || r.Updated > 9007199254740000 || r.Rev == "" || r.Priority < 0 || r.Priority > 3 {
			return d, bad
		}
		if r.Date != "" {
			if _, err := time.Parse("2006-01-02", r.Date); err != nil {
				return d, bad
			}
		}
		if r.EndDate != "" {
			if _, e := time.Parse("2006-01-02", r.EndDate); e != nil || r.Date == "" || r.EndDate < r.Date {
				return d, bad
			}
		}
		if r.End != "" {
			if _, err := time.Parse("15:04", r.End); err != nil || r.Time == "" || (r.EndDate <= r.Date && r.Time >= r.End) {
				return d, bad
			}
		}
		if r.Time != "" {
			if _, err := time.Parse("15:04", r.Time); err != nil {
				return d, bad
			}
		}
		ids[r.ID] = true
	}
	return d, nil
}
func Merge(a, b Doc) Doc {
	out := Doc{1, []Item{}}
	idx := map[string]int{}
	for _, d := range []Doc{a, b} {
		for _, r := range d.Items {
			i, ok := idx[r.ID]
			if !ok {
				idx[r.ID] = len(out.Items)
				out.Items = append(out.Items, r)
				continue
			}
			old := out.Items[i]
			if r.Updated > old.Updated || r.Updated == old.Updated && r.Rev > old.Rev {
				out.Items[i] = r
			}
		}
	}
	return out
}
func Write(path string, b []byte) error {
	dir := filepath.Dir(path)
	if e := os.MkdirAll(dir, 0700); e != nil {
		return e
	}
	f, e := os.CreateTemp(dir, ".bear-*")
	if e != nil {
		return e
	}
	defer os.Remove(f.Name())
	if _, e = f.Write(b); e == nil {
		e = f.Sync()
	}
	if err := f.Close(); e == nil {
		e = err
	}
	if e != nil {
		return e
	}
	return os.Rename(f.Name(), path)
}
