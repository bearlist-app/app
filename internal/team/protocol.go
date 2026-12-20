// Package team implements account-scoped sharing separately from private sync.
package team

import (
	"bearlist/internal/syncdb"
	"encoding/json"
	"fmt"
	"regexp"
	"slices"
	"strings"
)

type Room struct {
	ID       string         `json:"id"`
	Owner    string         `json:"owner"`
	Members  []string       `json:"members"`
	Activity []syncdb.Event `json:"activity"`
}

type Request struct {
	Action string        `json:"action"`
	ID     string        `json:"id"`
	Member string        `json:"member"`
	Items  []syncdb.Item `json:"items"`
}
type Response struct {
	Version int           `json:"version"`
	User    string        `json:"user"`
	Rooms   []Room        `json:"rooms"`
	Items   []syncdb.Item `json:"items"`
}

var roomID = regexp.MustCompile("^team:[A-Za-z0-9_-]{1,80}$")

func scope(r syncdb.Item) string {
	if r.Kind == "list" {
		return r.ID
	}
	return r.List
}

// A foreign record must never be able to replace a local item or join a
// private subtree, even if the user happens to know its UUID.
func validate(items []syncdb.Item) error {
	raw, e := json.Marshal(syncdb.Doc{Version: 1, Items: items})
	if e != nil {
		return e
	}
	if _, e = syncdb.Decode(raw); e != nil {
		return e
	}
	for _, r := range items {
		if !roomID.MatchString(scope(r)) || r.Demo ||
			(r.Kind == "list" && (r.Deleted || r.List != "" || r.Parent != "" || r.Trash)) ||
			(r.Kind == "task" && (!strings.HasPrefix(r.ID, r.List+":") || r.Parent != "" && !strings.HasPrefix(r.Parent, r.List+":"))) ||
			(r.Kind != "list" && r.Kind != "task") {
			return fmt.Errorf("协作记录不属于指定清单")
		}
	}
	return nil
}
func (v Response) validate(user string) error {
	if v.Version != 1 || v.User != user || v.Rooms == nil {
		return fmt.Errorf("协作响应格式错误或账号不匹配")
	}
	if e := validate(v.Items); e != nil {
		return e
	}
	rooms := map[string]bool{}
	for _, r := range v.Rooms {
		if !roomID.MatchString(r.ID) || !slices.Contains(r.Members, user) {
			return fmt.Errorf("无效的协作权限")
		}
		rooms[r.ID] = true
	}
	for _, r := range v.Items {
		if !rooms[scope(r)] {
			return fmt.Errorf("响应包含其他清单的任务")
		}
	}
	return nil
}
