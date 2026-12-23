"""Verify the four-platform build, prepare offline signatures and check the CLI batch."""
import argparse
import android_transfer
import hashlib
import io
import json
import os
import re
import subprocess
import urllib.request
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
API = "https://api.github.com/repos/bearlist-app/app/actions"
REQUEST = ROOT / "installer/pc-draft.json"
NOTES = ROOT / "installer/pc-notes.yaml"
SITE = "https://bearlist.tencent.enas.ltd"
PACKAGES = {
    "windows-amd64": "windows-amd64.msi",
    "darwin-arm64": "macos-arm64.pkg",
    "linux-amd64": "linux-amd64.deb",
}


def require(ok, reason):
    if not ok:
        raise ValueError(reason)


def save(path, data):
    path.write_text(json.dumps(data, indent=2, ensure_ascii=False) + "\n", "utf8", newline="\n")


def fetch(path, binary=False):
    req = urllib.request.Request(API + path)
    if os.getenv("GH_TOKEN"):
        # Do not forward the GitHub token on storage redirects.
        req.add_unredirected_header("Authorization", "Bearer " + os.environ["GH_TOKEN"])
    with urllib.request.urlopen(req, timeout=120) as response:
        return response.read(260 << 20) if binary else json.load(response)


def metadata(run_id, commit):
    require(type(run_id) is int and run_id > 0 and re.fullmatch("[0-9a-f]{40}", commit), "无效的构建号或提交")
    run = fetch(f"/runs/{run_id}")
    require(run["head_sha"] == commit and run["head_branch"] == "codex/release/desktop"
            and run["event"] == "push" and run["conclusion"] == "success"
            and run["repository"]["full_name"] == "bearlist-app/app"
            and run["path"] == ".github/workflows/clients.yml", "仅接受指定提交成功的桌面打包分支构建")
    return fetch(f"/runs/{run_id}/artifacts")["artifacts"]


def unpack(raw, archive_hash, platform, cfg, version):
    require("sha256:" + hashlib.sha256(raw).hexdigest() == archive_hash, "Actions 归档摘要不匹配")
    suffix = "android.apk" if platform == "android" else PACKAGES[platform]
    name = f"BearList-{version}-{suffix}"
    with zipfile.ZipFile(io.BytesIO(raw)) as archive:
        entries = [e for e in archive.infolist() if not e.is_dir()]
        require(len(entries) == 3 and all(0 < e.file_size <= 256 << 20 for e in entries), "归档内容异常")
        files = {e.filename.rsplit("/", 1)[-1]: e for e in entries}
        require(set(files) == {name, "clients.json", "SHA256SUMS.txt"}, "安装包平台、版本或文件清单不符")
        manifest = json.loads(archive.read(files["clients.json"]))
        payload = archive.read(files[name])
    digest = hashlib.sha256(payload).hexdigest()
    require(manifest["version"] == version and manifest["applicationId"] == cfg["applicationId"]
            and manifest["buildNumber"] == cfg["buildNumber"] and manifest["targets"] == (["android"] if platform == "android" else ["desktop"])
            and manifest["updates"] == SITE and cfg["updates"] == SITE
            and re.fullmatch(r"https://[a-zA-Z0-9.-]+(:\d+)?", manifest["server"])
            and manifest["files"] == [{"name": name, "sha256": digest}], "构建配置或安装包摘要错误")
    return manifest, name, payload


def main():
    p = argparse.ArgumentParser()
    p.add_argument("mode", choices=("sign", "verify"))
    p.add_argument("--run", type=int)
    p.add_argument("--commit")
    p.add_argument("--signer", type=Path)
    p.add_argument("--key", type=Path)
    p.add_argument("--cache", type=Path)
    p.add_argument("--out", required=True, type=Path)
    p.add_argument("--cli", required=True, type=Path)
    p.add_argument("--apk", type=Path, help="本机已签名的正式 APK")
    p.add_argument("--transfer", type=Path, help="另存公开签名差异，用作草稿任务输入")
    args = p.parse_args()
    sign = args.mode == "sign"
    if sign:
        require(args.signer and args.key and args.commit and args.run, "签名需要构建号、提交、签名工具及密钥路径")
        request = {"run": args.run, "commit": args.commit, "signatures": {}}
    else:
        request = json.loads(REQUEST.read_text("utf8"))
    artifacts = metadata(request["run"], request["commit"])
    cfg = json.loads((ROOT / "installer/clients.json").read_text("utf8"))
    version = json.loads((ROOT / "frontend/package.json").read_text("utf8"))["version"]
    require(re.fullmatch(r"\d+\.\d+\.\d+", version), "无效的客户端版本")
    args.out.mkdir(parents=True, exist_ok=False)
    out = args.out.resolve()
    batch = {"version": version, "buildNumber": cfg["buildNumber"], "files": []}
    server = None
    if sign:
        require(args.apk and args.transfer, "四端发布需要本机签名的 APK 和传输文件路径")
    else:
        require(not args.apk and not args.transfer and "android" in request, "缺少 Android 签名记录")
    platforms = ["android", *PACKAGES]
    for platform in platforms:
        matches = [a for a in artifacts if a["name"] == "client-" + platform and not a["expired"]]
        require(len(matches) == 1, "缺少有效产物或出现重复平台 " + platform)
        a = matches[0]
        raw = ((args.cache / (a["name"] + ".zip")).read_bytes() if args.cache
               else fetch(f"/artifacts/{int(a['id'])}/zip", True))
        m, name, payload = unpack(raw, a["digest"], platform, cfg, version)
        require(server is None or server == m["server"], "安装包的同步地址不一致")
        server = m["server"]
        if platform == "android":
            batch["files"].append(android_transfer.prepare(payload, out / name, request, args.apk, args.transfer))
            continue
        (out / name).write_bytes(payload)
        batch["files"].append(m["files"][0])
    save(out / "clients.json", batch)
    for platform in PACKAGES:
        path = out / (platform + ".json")
        if sign:
            subprocess.run([args.signer.resolve(), "-platform", platform, "-dir", out, "-key", args.key.resolve()],
                           cwd=ROOT, check=True)
            request["signatures"][platform] = json.loads(path.read_text("utf8"))
        else:
            # Match the offline Go signer (no trailing newline).
            path.write_bytes(json.dumps(request["signatures"][platform], indent=2).encode("utf8"))
    (out / "notes.yaml").write_bytes(NOTES.read_bytes())
    subprocess.run([args.cli.resolve(), "release", "publish", "--manifest", out / "clients.json",
                    "--notes", out / "notes.yaml", "--target", ",".join(platforms), "--draft", "--dry-run"], check=True)
    sums = [f"{hashlib.sha256(f.read_bytes()).hexdigest()}  {f.name}\n" for f in sorted(out.iterdir())]
    (out / "SHA256SUMS.txt").write_text("".join(sums), "utf8", newline="\n")
    if sign:
        save(REQUEST, request)


if __name__ == "__main__":
    main()
