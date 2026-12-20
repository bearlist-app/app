package frontend

import (
	"embed"
	"encoding/json"
)

//go:embed package.json
var metadata []byte

func Version() string {
	var pkg struct{ Version string }
	if err := json.Unmarshal(metadata, &pkg); err != nil {
		panic(err)
	}
	return pkg.Version
}

//go:embed all:dist-client
var Files embed.FS
