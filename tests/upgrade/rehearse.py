"""Run only on disposable GitHub hosted machines. No production credentials."""
import base64
import contextlib
import hashlib
import http.server
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import threading
import zipfile

ROOT = Path(__file__).resolve().parents[2]
HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(ROOT / "installer"))
import pc_release as pc

DRAFTS = {
    "2.2.12": "b9613dd728f8482939d2a272bdb2cd2e414fcfdd",
    "2.2.11": "bcc278caeb9ed52bd374305b03ff6b73063a5548",
    "2.2.10": "2af98502032fe3865734b7d4397adeda76b962c5",
    "2.2.9": "b31995f5a5adc3405cdb2aa22114496a2cacf5be",
    "2.2.8": "9ad0a815985b90ea25cff3595f56fc9cfa2426f1",
    "2.2.7": "a8ed70982be20b21d1e24a76e4376e240907c860",
    "2.2.5": "4bffee4f97299e5b73588bb89422383b88f97e98",
    "2.2.4": "58077459417e26f87c11599785c43f81c42b2c00",
    "2.2.2": "300db799556d2b584e275fb1e5c127048b2be145",
    "2.2.1": "72c6e56078655666e0762fb923a89f7293534c79",
    "2.2.13": "905003dde786aef048310e0de6d3615ae07b3d50",
}


def run(*args):
    return subprocess.check_output(args, cwd=ROOT).decode("utf8").strip()


def target():
    return run("go", "env", "GOOS") + "-" + run("go", "env", "GOARCH")


def draft(version):
    return json.loads(run("git", "show", DRAFTS[version] + ":installer/pc-draft.json"))


def fetch(work, version):
    spec = draft(version)
    platform = target()
    cfg = json.loads(run("git", "show", spec["commit"] + ":installer/clients.json"))
    entries = pc.metadata(spec["run"], spec["commit"])
    entry, = [a for a in entries if a["name"] == "client-" + platform and not a["expired"]]
    raw = pc.fetch("/artifacts/%d/zip" % entry["id"], True)
    manifest, name, payload = pc.unpack(raw, entry["digest"], platform, cfg, version)
    sig = spec["signatures"][platform]
    pc.require(sig["SHA256"] == hashlib.sha256(payload).hexdigest(), "wrong installer")
    (work / name).write_bytes(payload)
    (work / (version + ".json")).write_text(json.dumps(sig), encoding="utf8")
    return manifest["server"], manifest["updates"]


def install(path, version, manual=False):
    if sys.platform == "win32":
        args = ["msiexec.exe", "/i", path, "/qn", "/norestart"]
        if version == "2.2.10":
            args.append("MANUALTRANSFERS=1")
        subprocess.run(args, check=True)
        import winreg
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, r"Software\BearList\Installer") as key:
            actual = winreg.QueryValueEx(key, "Version")[0]
            if manual:
                pc.require(winreg.QueryValueEx(key, "ManualTransfers")[0] == "1",
                           "installer lost the manual transfer preference")
        binary, = (Path(os.environ["LOCALAPPDATA"]) / "Programs/BearList").glob("*.exe")
    elif sys.platform == "darwin":
        subprocess.run(["sudo", "/usr/sbin/installer", "-pkg", path, "-target", "/"], check=True)
        bundles = list(Path("/Applications").glob("*.app/Contents/MacOS/BearList"))
        for f in bundles:
            print("BUNDLE", f.parents[2].name, run("plutil", "-extract", "CFBundleShortVersionString", "raw", f.parents[1] / "Info.plist"), flush=True)
        binary, = bundles
        actual = run("plutil", "-extract", "CFBundleShortVersionString", "raw", binary.parents[1] / "Info.plist")
    else:
        subprocess.run(["sudo", "dpkg", "-i", path], check=True)
        actual = run("dpkg-query", "-W", "-f=${Version}", "bearlist")
        binary = Path("/usr/bin/bearlist")
    pc.require(actual == version and binary.is_file(), "wrong installed version " + actual)
    return binary


class Account(http.server.BaseHTTPRequestHandler):
    def do_POST(self):
        data = json.loads(self.rfile.read(int(self.headers['Content-Length'])))
        if self.path == '/member/access':
            result = {"allowed": {"assistant": True}}
        elif self.path == "/member/ai-config":
            # Model an account that keeps encrypted profiles across client restarts.
            scene, action = data["scene"], data["action"]
            key = base64.b64encode(self.server.test_key).decode()
            if action == "read":
                result = self.server.scenes.get(scene, {"revision": 0})
            elif action == "prepare" and scene not in self.server.scenes:
                result = {"revision": 0, "key": key}
            elif action == "write" and scene not in self.server.scenes:
                blob = data["ciphertext"]
                assert b"fixture-" not in base64.b64decode(blob)
                result = {"revision": 1, "key": key, "ciphertext": blob}
                self.server.scenes[scene] = result
            else:
                return self.send_error(409)
        else:
            return self.send_error(400)
        self.send_response(200)
        self.end_headers()
        self.wfile.write(json.dumps(result).encode())

    def do_GET(self):
        if self.path != "/account":
            return self.send_error(404)
        self.send_response(200)
        self.end_headers()
        self.wfile.write(b'{"user":"upgrade-test","service":"bearlist"}')


def exercise(work, version, url):
    src = work / version
    src.mkdir()
    subprocess.run(["git", "archive", "--format=zip", "-o", work / "source.zip",
                    draft(version)["commit"]], check=True, cwd=ROOT)
    with zipfile.ZipFile(work / "source.zip") as archive:
        archive.extractall(src)
    # Only the native API is tested. Version metadata still comes from that release.
    assets = src / "frontend/dist-client"
    assets.mkdir(exist_ok=True)
    (assets / "index.html").write_text("<html></html>")
    code = (HERE / "upgrade_test.go.in").read_text("utf8")
    if sys.platform != "win32":
        # The test suite replaces the OS keychain with an in-memory fixture.
        code = code.replace("import (", 'import (\n "github.com/zalando/go-keyring"')
        code = code.replace("// keychain", 'if err := keyring.Set("org.bearlist.desktop","credentials-v1",base64.StdEncoding.EncodeToString(make([]byte,32))); err != nil { t.Fatal(err) }')
    if version in ("2.2.1", "2.2.2", "2.2.4", "2.2.5", "2.2.7", "2.2.8"):
        check = 'if mode == "plan" { e = a.SetAI(base, chat, audio, key) }'
    elif version in ("2.2.11", "2.2.12"):
        check = 'e = a.SaveSyncedScene(mode, base, chat, audio, key, false, "0")'
    elif version != "2.2.13":
        check = 'e = a.SaveScene(mode, base, chat, audio, key, false)'
    else:
        check = """if os.Getenv("SINGLE_SCENE") == "yes" { chat, audio, key = "chat-plan","audio-plan","fixture-plan" }
        c, problem := a.readScene(mode)
        if problem != nil || c.URL != base || c.Chat != chat || c.Audio != audio || c.Key != key {t.Fatal("AI mismatch", mode, problem)}
        meta, problem := a.SyncedScene(mode)
        if problem != nil || len(meta)!=6 || meta[5]!="saved" || strings.Contains(strings.Join(meta,","),key){ t.Fatal("bad key state",mode) }
        if os.Getenv("SCENE_SOURCE")!=meta[4] {t.Fatal("unexpected profile source",mode,meta[4])}"""
    (src / "apps/desktop/upgrade_test.go").write_text(code.replace("// scene", check), "utf8")
    env = dict(os.environ, TEST_PACKAGES=str(work), TEST_VERSION=version, BEAR_CLIENT_URL=url)
    subprocess.run(["go", "test", "-count=1", "-tags", "clientrelease,webkit2_41",
                    "-run", "^TestPackageUpgrade$", "-v", "./apps/desktop"], cwd=src, check=True, env=env)


@contextlib.contextmanager
def local_account():
    with http.server.HTTPServer(("127.0.0.1", 0), Account) as server:
        server.test_key = os.urandom(32)
        server.scenes = {}
        worker = threading.Thread(target=server.serve_forever)
        worker.start()
        try:
            yield "http://127.0.0.1:%d" % server.server_port
        finally:
            server.shutdown()
            worker.join()


def main(action, previous):
    pc.require(os.getenv("GITHUB_ACTIONS") == "true" and os.getenv("TEST_RUNNER") == "github-hosted"
               and os.getenv("GITHUB_REPOSITORY") == "bearlist-app/app", "hosted runners only")
    pc.require(previous in DRAFTS and previous != "2.2.13", "invalid source release")
    work = Path(os.environ["RUNNER_TEMP"]) / "upgrade-test"
    if action == "fetch":
        work.mkdir()
        old = fetch(work, previous)
        new = fetch(work, "2.2.13")
        pc.require(old == new, "Cloud or update origin changed")
        return
    pc.require(action == "install", "unexpected mode")
    shutil.copyfile(HERE / "sample.json", work / "sample.json")
    binary = install(work / ("BearList-" + previous + "-" + pc.PACKAGES[target()]), previous)
    first = hashlib.sha256(binary.read_bytes()).digest()
    minor = int(previous.split(".")[-1])
    os.environ["SINGLE_SCENE"] = "yes" if minor <= 8 else "no"
    os.environ["SCENE_SOURCE"] = "cloud" if minor >= 11 else "local"
    with local_account() as url:
        exercise(work, previous, url)
        path = Path((work / "download.path").read_text(encoding="utf8"))
        pc.require(hashlib.sha256(path.read_bytes()).hexdigest() ==
                   draft("2.2.13")["signatures"][target()]["SHA256"], "download changed")
        profile = path.parents[1]

        def snapshot():
            return {p: hashlib.sha256(p.read_bytes()).digest()
                    for p in profile.rglob("*") if p.is_file() and path.parent not in p.parents}

        saved = snapshot()
        pc.require(any(p.name == "data.json" for p in saved), "missing profile")
        binary = install(path, "2.2.13", manual=previous == "2.2.10")
        pc.require(first != hashlib.sha256(binary.read_bytes()).digest(), "binary unchanged")
        pc.require(saved == snapshot(), "installer altered profile")
        exercise(work, "2.2.13", url)
        pc.require(saved == snapshot(), "reopening altered profile")
        print("PASS", target(), previous, "-> 2.2.13")


if __name__ == "__main__":
    main(*sys.argv[1:])
