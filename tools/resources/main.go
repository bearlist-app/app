package main

import (
	"github.com/tc-hib/winres"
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
	check(rs.SetIcon(winres.ID(3), icon))
	rs.SetManifest(winres.AppManifest{DPIAwareness: winres.DPIPerMonitorV2})
	out, e := os.Create("apps/desktop/bear_windows_amd64.syso")
	check(e)
	defer out.Close()
	check(rs.WriteObject(out, winres.ArchAMD64))
}
