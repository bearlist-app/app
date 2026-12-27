// Run with node after frontend/npm ci. Exercise the same module as the APK.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const ts = require("../frontend/node_modules/typescript");
const { test } = require("node:test");
const src = "../frontend/src/client/androidUpdates.ts";
const latest = {
  ID: "a".repeat(48),
  Platform: "android",
  Version: "2.2.14",
  Build: 20214,
  Name: "BearList-2.2.14-android.apk",
  Reason: "",
};
const ua = "Android BearListUpdates/20213 BearListAndroid/2.2.13";
function setup(userAgent = ua) {
  const mod = {},
    intervals = [],
    calls = [],
    opened = [],
    storage = new Map();
  const window = Object.assign(new EventTarget(), {
    setInterval: (fn, ms) => intervals.push({ fn, ms }),
  });
  const document = Object.assign(new EventTarget(), { hidden: false });
  const state = { now: 123456789, data: [latest], ok: true };
  const context = {
    window,
    document,
    exports: mod,
    navigator: { userAgent },
    location: { pathname: "/app", assign: (url) => opened.push(url) },
    localStorage: {
      getItem: (k) => storage.get(k),
      setItem: (k, v) => storage.set(k, v),
    },
    Date: { now: () => state.now },
    fetch: async (url, opts) => {
      calls.push({ url, opts });
      return { ok: state.ok, json: async () => state.data };
    },
  };
  vm.runInNewContext(
    ts.transpileModule(fs.readFileSync(require.resolve(src), "utf8"), {
      compilerOptions: {
        target: ts.ScriptTarget.ES2022,
        module: ts.ModuleKind.CommonJS,
      },
    }).outputText,
    context,
  );
  return { mod, intervals, calls, opened, window, document, state };
}
const settle = () => new Promise((resolve) => setImmediate(resolve));
test("APK checks at startup, ignores concurrent requests and opens only after a tap", async () => {
  const { mod, calls, opened } = setup();
  mod.startAndroidUpdates();
  await mod.checkAndroid();
  await settle();
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "/__bearlist/android-updates");
  assert.equal(calls[0].opts.credentials, "omit");
  assert.equal(calls[0].opts.cache, "no-store");
  assert.equal(mod.androidStatus().version, "2.2.14");
  assert.equal(mod.androidStatus().show, true);
  assert.deepEqual(opened, []);
  mod.openAndroidDownload();
  assert.deepEqual(opened, ["bearlist-update://download/" + latest.ID]);
});
test("snoozing 2.2.14 does not suppress 2.2.15, even on manual refresh", async () => {
  const { mod, state } = setup();
  await mod.checkAndroid();
  mod.snoozeAndroid();
  state.data = [
    {
      ...latest,
      ID: "b".repeat(48),
      Version: "2.2.15",
      Build: 20215,
      Name: "BearList-2.2.15-android.apk",
    },
  ];
  await mod.checkAndroid();
  assert.equal(mod.androidStatus().version, "2.2.15");
  assert.equal(mod.androidStatus().show, true);
});
test("offline launch retries on reconnect and resumes after an hour", async () => {
  const { mod, window, calls, state } = setup();
  state.ok = false;
  mod.startAndroidUpdates();
  await settle();
  assert.equal(mod.androidStatus().show, false);
  state.ok = true;
  window.dispatchEvent(new Event("online"));
  await settle();
  assert.equal(mod.androidStatus().show, true);
  window.dispatchEvent(new Event("focus"));
  assert.equal(calls.length, 2);
  state.now += 3600000;
  window.dispatchEvent(new Event("focus"));
  await settle();
  assert.equal(calls.length, 3);
});
test("no prompts for browsers, iOS, desktop or old WebView without a handler", async () => {
  for (const agent of [
    "Android",
    "iPhone",
    "Windows",
    "BearListAndroid/2.2.13",
  ]) {
    const { mod, calls, intervals } = setup(agent);
    mod.startAndroidUpdates();
    await mod.checkAndroid();
    assert.equal(calls.length + intervals.length, 0);
  }
});
test("only newer Android releases with increasing build and valid metadata qualify", async () => {
  const { mod, state } = setup();
  for (const override of [
    { Platform: "ios" },
    { Reason: "withdrawn" },
    { Build: 20213 },
    { Version: "2.2.9", Name: "BearList-2.2.9-android.apk" },
    { Version: "2.2.13", Name: "BearList-2.2.13-android.apk" },
    { ID: "https://elsewhere.example" },
    { Name: "bad.apk" },
    { Build: "20215" },
  ]) {
    state.data = [{ ...latest, ...override }];
    await mod.checkAndroid();
    assert.equal(mod.androidStatus().show, false);
  }
  state.data = [
    {
      ...latest,
      Version: "2.10.0",
      Build: 21000,
      Name: "BearList-2.10.0-android.apk",
    },
  ];
  await mod.checkAndroid();
  assert.equal(mod.androidStatus().version, "2.10.0");
});
test("snooze, foreground throttle, online retry, withdrawal and offline handling", async () => {
  const { mod, state, document, window, calls, intervals } = setup();
  mod.startAndroidUpdates();
  await settle();
  mod.snoozeAndroid();
  assert.equal(mod.androidStatus().show, false);
  assert.equal(mod.androidStatus().version, latest.Version);
  document.dispatchEvent(new Event("visibilitychange"));
  assert.equal(calls.length, 1);
  document.hidden = true;
  state.now += 6 * 3600000;
  intervals[0].fn();
  assert.equal(calls.length, 1);
  document.hidden = false;
  document.dispatchEvent(new Event("visibilitychange"));
  await settle();
  assert.equal(calls.length, 2);
  assert.equal(mod.androidStatus().show, false);
  state.now += 24 * 3600000;
  intervals[0].fn();
  await settle();
  assert.equal(mod.androidStatus().show, true);
  state.ok = false;
  await mod.checkAndroid();
  assert.match(mod.androidStatus().message, /重试/);
  state.ok = true;
  state.data = [];
  window.dispatchEvent(new Event("online"));
  await settle();
  assert.equal(mod.androidStatus().version, "");
  assert.equal(mod.androidStatus().show, false);
});
