// Only the packaged WebView can serve the local catalog route and open the
// release page in a system browser. The PWA has its own service worker.
export const androidVersion = /\bBearListAndroid\/(\d+\.\d+\.\d+)\b/.exec(
  navigator.userAgent,
)?.[1];
const build = Number(
  /\bBearListUpdates\/(\d+)\b/.exec(navigator.userAgent)?.[1],
);
export const androidUpdates = Boolean(
  location.pathname === "/app" &&
  androidVersion &&
  Number.isSafeInteger(build) &&
  build > 0,
);

const hour = 3600000;
const snoozeKey = "bearlist.android.update.snooze";
let lastCheck = 0;
let started = false;
let status = { busy: false, version: "", id: "", message: "", show: false };
const listeners = new Set<() => void>();
export const androidStatus = () => status;
export function subscribeAndroid(fn: () => void) {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}
function set(changes: Partial<typeof status>) {
  status = { ...status, ...changes };
  listeners.forEach((fn) => fn());
}

function newer(version: string) {
  if (!androidVersion || !/^\d+\.\d+\.\d+$/.test(version)) return false;
  const installed = androidVersion.split(".").map(Number);
  const candidate = version.split(".").map(Number);
  if (!candidate.every(Number.isSafeInteger)) return false;
  const diff = candidate.findIndex((n, i) => n !== installed[i]);
  return diff >= 0 && candidate[diff] > installed[diff];
}

let snoozed = "";
try {
  if (androidUpdates) snoozed = localStorage.getItem(snoozeKey) || "";
} catch {
  /* A session-only dismissal still works. */
}

export function snoozeAndroid() {
  snoozed = status.id + ":" + Date.now();
  set({ show: false });
  try {
    localStorage.setItem(snoozeKey, snoozed);
  } catch {
    /* storage unavailable */
  }
}

export function openAndroidDownload() {
  if (status.id) location.assign("bearlist-update://download/" + status.id);
}

export async function checkAndroid() {
  if (!androidUpdates || status.busy) return;
  set({ busy: true, message: "正在检查更新…" });
  try {
    const res = await fetch("/__bearlist/android-updates", {
      cache: "no-store",
      credentials: "omit",
      redirect: "error",
    });
    if (!res.ok) throw Error();
    const rows = await res.json();
    if (!Array.isArray(rows)) throw Error();
    const apk = rows.find((row) => row?.Platform === "android" && !row.Reason);
    if (
      apk &&
      (typeof apk.ID !== "string" ||
        !/^[a-f0-9]{48}$/.test(apk.ID) ||
        typeof apk.Version !== "string" ||
        !/^\d+\.\d+\.\d+$/.test(apk.Version) ||
        apk.Name !== "BearList-" + apk.Version + "-android.apk" ||
        !Number.isSafeInteger(apk.Build) ||
        apk.Build < 1)
    )
      throw Error();
    lastCheck = Date.now();
    if (!apk || apk.Build <= build || !newer(apk.Version)) {
      set({ id: "", version: "", show: false, message: "当前已是最新版本" });
      return;
    }
    const [id, time] = snoozed.split(":");
    const age = lastCheck - Number(time);
    set({
      id: apk.ID,
      version: apk.Version,
      message: "覆盖安装，无需卸载",
      show: !(id === apk.ID && age >= 0 && age < 24 * hour),
    });
  } catch {
    lastCheck = 0;
    set({ message: "无法检查更新，请联网后重试" });
  } finally {
    set({ busy: false });
  }
}

export function startAndroidUpdates() {
  if (!androidUpdates || started) return;
  started = true;
  const resume = () => {
    const age = Date.now() - lastCheck;
    if (!document.hidden && (!lastCheck || age < 0 || age >= hour))
      void checkAndroid();
  };
  document.addEventListener("visibilitychange", resume);
  window.addEventListener("online", resume);
  window.addEventListener("pageshow", resume);
  window.addEventListener("focus", resume);
  window.setInterval(resume, 6 * hour);
  resume();
}
