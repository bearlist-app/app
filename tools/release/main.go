// Command release signs a built installer offline. Never upload the signing seed.
package main

import (
	"bearlist/internal/release"
	"crypto/ed25519"
	"crypto/rand"
	"encoding/base64"
	"encoding/json"
	"flag"
	"log"
	"os"
	"path/filepath"
	"strings"
)

func check(e error) {
	if e != nil {
		log.Fatal(e)
	}
}

func main() {
	key := flag.String("key", "", "发布私钥文件路径")
	initKey := flag.Bool("init", false, "生成新的私钥并输出公钥文件")
	pub := flag.String("public", "apps/desktop/update.pub", "客户端公钥文件")
	dir := flag.String("dir", "build", "安装包及清单目录")
	target := flag.String("platform", "", "例如 windows-amd64")
	flag.Parse()
	if *key == "" {
		log.Fatal("请指定 -key")
	}
	if *initKey {
		if _, e := os.Stat(*pub); !os.IsNotExist(e) {
			log.Fatal("公钥文件已存在，请使用其他路径")
		}
		pk, sk, e := ed25519.GenerateKey(rand.Reader)
		check(e)
		f, e := os.OpenFile(*key, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
		check(e)
		_, e = f.Write(sk.Seed())
		check(e)
		check(f.Close())
		check(os.WriteFile(*pub, []byte(base64.StdEncoding.EncodeToString(pk)+"\n"), 0644))
		return
	}
	seed, e := os.ReadFile(*key)
	check(e)
	if len(seed) != ed25519.SeedSize {
		log.Fatal("密钥格式错误")
	}
	raw, e := os.ReadFile("frontend/package.json")
	check(e)
	var pkg struct{ Version string }
	check(json.Unmarshal(raw, &pkg))
	m := release.Manifest{Platform: *target, Version: pkg.Version}
	if m.Filename() == "" {
		log.Fatal("版本或平台无效")
	}
	m.SHA256, e = release.Hash(filepath.Join(*dir, m.Filename()))
	check(e)
	check(m.Sign(ed25519.NewKeyFromSeed(seed)))
	raw, e = os.ReadFile(*pub)
	check(e)
	pk, e := base64.StdEncoding.DecodeString(strings.TrimSpace(string(raw)))
	check(e)
	if !m.Verify(pk, *target) {
		log.Fatal("签名与客户端公钥不匹配")
	}
	raw, e = json.MarshalIndent(m, "", "  ")
	check(e)
	check(os.WriteFile(filepath.Join(*dir, *target+".json"), raw, 0644))
}
