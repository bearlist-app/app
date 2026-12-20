import {execFileSync} from "node:child_process";
import {readFileSync, writeFileSync, readdirSync} from "node:fs";
import {join} from "node:path";

const read = path => readFileSync(path, "utf8");
const go = (...args) => execFileSync("go", args, {encoding:"utf8"}).trim();
const sections = [];
function collect(name, dir) {
  const files = readdirSync(dir).filter(n=>/^(LICENSE|NOTICE|COPYING)(\.(txt|md))?$/i.test(n)).sort();
  if (!files.length) throw Error("缺少第三方许可 " + name);
  sections.push(name, ...files.map(n=>read(join(dir,n))));
}
collect(go("version"),go("env","GOROOT"));
const modules = go("list","-tags","clientrelease,desktop,production","-deps","-f",
  '{{with .Module}}{{if not .Main}}{{.Path}} {{.Version}}{{"\t"}}{{.Dir}}{{end}}{{end}}', "./apps/desktop");
for (const row of [...new Set(modules.split(/\r?\n/).filter(Boolean))].sort()){
  const [name,dir] = row.split("\t");
  collect(name,dir);
}
const {packages} = JSON.parse(read("frontend/package-lock.json"));
for (const [folder,dep] of Object.entries(packages)){
  if (!folder || dep.dev || dep.optional || dep.link) continue;
  const name = folder.split("node_modules/").pop();
  if (name.startsWith("@fontsource-variable/")) {
    const family = name.endsWith("serif-sc") ? "Serif" : "Sans";
    sections.push(name+" "+dep.version, read("frontend/public/Noto-"+family+"-SC-LICENSE.txt"));
  } else {
    if (name==="ical.js") sections.push("ical.js source: https://registry.npmmirror.com/ical.js/-/ical.js-"+dep.version+".tgz");
    collect(name+" "+dep.version, join("frontend",folder));
  }
}
writeFileSync("build/installer/THIRD-PARTY-NOTICES.txt",sections.join("\n\n"));
