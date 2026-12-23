"""Transfer the locally signed APK as a public binary delta from the verified CI artifact."""
import base64
import hashlib
import os
from pathlib import Path
import subprocess
import tempfile

CERT = "4baf2810c65c87709864014525a5866b5af31d3472d3f8e12d2e65da6e469e76"


def sha(data):
    return hashlib.sha256(data).hexdigest()


def check_apk(path):
    tools = Path(os.environ["BEAR_ANDROID_TOOLS"]).resolve()
    output = subprocess.check_output(["java", "-jar", tools / "lib/apksigner.jar",
                                      "verify", "--verbose", "--print-certs", path], text=True)
    fingerprints = [line.split(": ", 1)[-1] for line in output.splitlines()
                    if "certificate SHA-256 digest:" in line]
    if fingerprints != [CERT]:
        raise ValueError("Android 发行证书不匹配")


def make_delta(original, signed):
    with tempfile.TemporaryDirectory() as d:
        for folder, data in (("before", original), ("after", signed)):
            target = Path(d, folder, "release.apk")
            target.parent.mkdir()
            target.write_bytes(data)
        diff = subprocess.run(["git", "diff", "--binary", "--no-index", "--no-ext-diff",
                               "--no-textconv", "before/release.apk", "after/release.apk"],
                              cwd=d, stdout=subprocess.PIPE)
        if diff.returncode != 1 or not 0 < len(diff.stdout) <= 48000:
            raise ValueError("APK 差异超出预期")
        return diff.stdout


def restore(original, meta, delta):
    if not 0 < len(delta) <= 48000 or sha(delta) != meta["patch"] or sha(original) != meta["source"]:
        raise ValueError("Android 签名差异或原始构建不匹配")
    with tempfile.TemporaryDirectory() as d:
        apk = Path(d, "release.apk")
        apk.write_bytes(original)
        subprocess.run(["git", "apply", "--binary", "-p2", "--include=release.apk"],
                       input=delta, cwd=d, check=True)
        result = apk.read_bytes()
        if sha(result) != meta["signed"]:
            raise ValueError("Android 安装包摘要错误")
        return result


def prepare(original, dest, request, signed=None, transfer=None):
    if signed:
        check_apk(signed)
        payload = signed.read_bytes()
        delta = make_delta(original, payload)
        request["android"] = {"source": sha(original), "signed": sha(payload), "patch": sha(delta)}
        transfer.write_bytes(base64.b64encode(delta))
    else:
        delta = base64.b64decode(os.environ["BEAR_APK_DELTA"], validate=True)
    dest.write_bytes(restore(original, request["android"], delta))
    check_apk(dest)
    return {"name": dest.name, "sha256": request["android"]["signed"]}
