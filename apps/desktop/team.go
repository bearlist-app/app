package main

import (
	"bearlist/internal/syncdb"
	"bearlist/internal/team"
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
)

func (a *App) teamCredentials() (config, error) {
	if !a.allowed() {
		return config{}, errLogin
	}
	var c config
	b, e := os.ReadFile(filepath.Join(a.profileDir(), "team.dat"))
	if e != nil {
		return c, e
	}
	b, e = protect(b, false)
	if e != nil {
		return c, e
	}
	e = json.Unmarshal(b, &c)
	if e == nil && c.Password == "" {
		if cred, err := a.credentials(); err == nil && c.User == cred.User && c.URL == strings.TrimSuffix(cred.URL, "/bearlist.json")+"/team.json" {
			c.Password = cred.Password
		} else {
			return config{}, errLogin
		}
	}
	return c, e
}
func (a *App) TeamAccount() ([]string, error) {
	c, e := a.teamCredentials()
	if os.IsNotExist(e) {
		return []string{"", ""}, nil
	}
	return []string{c.URL, c.User}, e
}
func (a *App) TeamLogin(url, user, password string) (string, error) {
	if !a.allowed() {
		return "", errLogin
	}
	path := filepath.Join(a.profileDir(), "team.dat")
	if url == "" {
		e := os.Remove(path)
		if os.IsNotExist(e) {
			e = nil
		}
		return "", e
	}
	// Never send the previous account's records on login.
	pass := password
	if a.auth != nil || pass == "" {
		cred, err := a.credentials()
		if err != nil || user != cred.User || url != strings.TrimSuffix(cred.URL, "/bearlist.json")+"/team.json" {
			return "", errLogin
		}
		pass = cred.Password
	}
	result, e := team.Exchange(url, user, pass, `{"action":"sync","items":[]}`)
	if e != nil {
		return "", e
	}
	raw, e := json.Marshal(config{URL: url, User: user, Password: password})
	if e != nil {
		return "", e
	}
	b, e := protect(raw, true)
	if e != nil {
		return "", e
	}
	return result, syncdb.Write(path, b)
}
func (a *App) TeamSync(raw string) (string, error) {
	c, e := a.teamCredentials()
	if e != nil {
		return "", e
	}
	return team.Exchange(c.URL, c.User, c.Password, raw)
}
