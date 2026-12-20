package main

import (
	"encoding/json"
	"github.com/tc-hib/winres"
	"github.com/tc-hib/winres/version"
	"image/png"
	"os"
)

func check(e error) {
	if e != nil {
		panic(e)
	}
}
func main() {
	f, e := os.Open("apps/desktop/resources/icon.png")
	check(e)
	defer f.Close()
	img, e := png.Decode(f)
	check(e)
	icon, e := winres.NewIconFromResizedImage(img, []int{256, 128, 64, 48, 32, 24, 16})
	check(e)
	ico, e := os.Create("apps/desktop/resources/bear.ico")
	check(e)
	check(icon.SaveICO(ico))
	check(ico.Close())
	var rs winres.ResourceSet
	data, err := os.ReadFile("frontend/package.json")
	check(err)
	var pkg struct{ Version string }
	check(json.Unmarshal(data, &pkg))
	var info version.Info
	info.SetProductVersion(pkg.Version)
	info.SetFileVersion(pkg.Version)
	check(info.Set(0, version.ProductName, "小熊清单"))
	check(info.Set(0, version.FileDescription, "小熊清单"))
	check(info.Set(0, version.CompanyName, "BearList"))
	check(info.Set(0, version.OriginalFilename, "小熊清单.exe"))
	rs.SetVersionInfo(info)
	check(rs.SetIcon(winres.ID(3), icon))
	rs.SetManifest(winres.AppManifest{DPIAwareness: winres.DPIPerMonitorV2})
	out, e := os.Create("apps/desktop/bear_windows_amd64.syso")
	check(e)
	defer out.Close()
	check(rs.WriteObject(out, winres.ArchAMD64))
}
