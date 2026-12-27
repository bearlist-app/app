// Run after npm ci in frontend. Simulate the WebView permission reply without a real mic.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
// WebView's communication-device enumeration checks both permissions even
// when the user has already granted microphone access.
const manifest = fs.readFileSync(require.resolve("../apps/android/AndroidManifest.xml"), "utf8");
for (const name of ["RECORD_AUDIO", "MODIFY_AUDIO_SETTINGS"]) {
  assert.ok(manifest.includes('android:name="android.permission.' + name + '"'),
    "Missing Android WebView audio permission: " + name);
}
const ts = require("../frontend/node_modules/typescript");
const source = fs.readFileSync(require.resolve("../frontend/src/client/microphone.ts"), "utf8");
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
});
const window = Object.assign(new EventTarget(), { setTimeout, clearTimeout, MediaRecorder: class {} });
let url, opened = 0, stopped = 0;
const navigator = {
  userAgent: "Android BearListMic/1 BearListAndroid/2.2.13",
  mediaDevices: {
    getUserMedia: async opts => {
      assert.deepEqual(Object.keys(opts), ["audio"]);
      assert.equal(opts.audio, true);
      opened++;
      return { getTracks: () => [{ stop: () => stopped++ }] };
    },
  },
};
const api = {};
vm.runInNewContext(outputText, {
  navigator, window, crypto: require("node:crypto").webcrypto, DOMException, exports: api,
  location: { assign(value) { url = value; } },
});
function reply(result, ticket = url.split("/").pop()) {
  window.dispatchEvent(new MessageEvent("message", { data: "bearlist-mic:" + ticket + ":" + result }));
}
(async () => {
  const request = () => api.microphone(() => true);
  const denied = request();
  assert.match(url, /^bearlist-mic:\/\/request\/[0-9a-f]{32}$/);
  const stale = url.split("/").pop();
  reply("denied");
  await assert.rejects(denied, { name: "NotAllowedError" });
  const next = request();
  reply("granted", stale);
  reply("busy");
  await assert.rejects(next, { name: "NotReadableError" });
  let current = true;
  const closed = api.microphone(() => current);
  current = false;
  reply("granted");
  await assert.rejects(closed, { name: "AbortError" });
  assert.equal(opened, 0);
  const granted = request();
  reply("granted");
  await granted;
  assert.equal(opened, 1);
  navigator.userAgent = "Android BearListAndroid/2.2.12";
  url = null;
  await request();
  assert.equal(url, null);
  navigator.userAgent = "Desktop";
  current = true;
  const pending = api.microphone(() => current);
  current = false;
  await assert.rejects(pending, { name: "AbortError" });
  assert.equal(stopped, 1);
  assert.equal(opened, 3);
  console.log("Android microphone permission and cancellation checks passed");
})().catch(error => { console.error(error); process.exitCode = 1; });
