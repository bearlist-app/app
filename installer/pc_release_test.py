import hashlib
import io
import json
import unittest
from unittest.mock import patch
import zipfile

import pc_release as pc
import android_transfer as apk


class ReleaseTest(unittest.TestCase):
    def test_signed_apk_transfer(self):
        before = b"apk\x00" * 10000
        after = before + b"changed"
        delta = apk.make_delta(before, after)
        meta = dict(source=apk.sha(before), patch=apk.sha(delta), signed=apk.sha(after))
        self.assertEqual(apk.restore(before, meta, delta), after)
        for key in meta:
            with self.subTest(key=key), self.assertRaises(ValueError):
                apk.restore(before, {**meta, key: "0" * 64}, delta)

    def test_requires_successful_release_push(self):
        run = dict(head_sha="1" * 40, head_branch="codex/release/desktop",
                   event="push", conclusion="success", path=".github/workflows/clients.yml",
                   repository={"full_name": "bearlist-app/app"})
        with patch.object(pc, "fetch", side_effect=[run, {"artifacts": []}]):
            self.assertEqual(pc.metadata(1, "1" * 40), [])
        for key, wrong in [("head_sha", "0" * 40), ("head_branch", "other"),
                           ("event", "pull_request"), ("conclusion", "failure"),
                           ("repository", {"full_name": "other/repo"})]:
            with self.subTest(key=key), patch.object(pc, "fetch", return_value={**run, key: wrong}):
                with self.assertRaises(ValueError):
                    pc.metadata(1, "1" * 40)

    def test_archive_and_installer_hashes(self):
        cfg = dict(applicationId="test.desktop", buildNumber=1, updates=pc.SITE)
        for platform, suffix in {**pc.PACKAGES, "android": "android.apk"}.items():
            name = "BearList-1.0.0-" + suffix
            m = dict(**cfg, server="https://sync.example.org", version="1.0.0", targets=["android" if platform == "android" else "desktop"],
                     files=[dict(name=name, sha256=hashlib.sha256(b"payload").hexdigest())])
            for data in (b"payload", b"corrupt"):
                buf = io.BytesIO()
                with zipfile.ZipFile(buf, "w") as z:
                    z.writestr("out/" + name, data)
                    z.writestr("out/clients.json", json.dumps(m))
                    z.writestr("out/SHA256SUMS.txt", "checksums")
                raw = buf.getvalue()
                digest = "sha256:" + hashlib.sha256(raw).hexdigest()
                with self.assertRaises(ValueError):
                    pc.unpack(raw, "incorrect", platform, cfg, "1.0.0")
                if data == b"payload":
                    self.assertEqual(pc.unpack(raw, digest, platform, cfg, "1.0.0")[2], data)
                else:
                    with self.assertRaises(ValueError):
                        pc.unpack(raw, digest, platform, cfg, "1.0.0")


if __name__ == "__main__":
    unittest.main()
