import { get, requestAccount } from "./store";

type Switches = Record<string, boolean>;
type Prefs = { values: Switches; changes: Switches; seed: string[] };

// Track user intent separately from short-lived native windows. An empty
// process list while logging in, quitting or updating is not a user edit.
export function widgetSync(
  kinds: string[],
  apply: (values: Switches) => void,
  status: (text: string) => void,
) {
  const { url, user } = get();
  const key = "bear-widgets:" + JSON.stringify([url, user]);
  const legacy = "bear-widgets";
  const valid = (input: Switches) =>
    Object.fromEntries(
      kinds
        .filter((k) => typeof input?.[k] === "boolean")
        .map((k) => [k, input[k]]),
    );
  let prefs: Prefs = { values: {}, changes: {}, seed: [] };
  const store = () => localStorage.setItem(key, JSON.stringify(prefs));
  const previous = localStorage.getItem(key);
  if (previous) {
    try {
      const data = JSON.parse(previous);
      prefs = {
        values: valid(data.values),
        changes: valid(data.changes),
        seed: kinds.filter(
          (k) => Array.isArray(data.seed) && data.seed.includes(k),
        ),
      };
    } catch {
      status("本机小组件记录损坏，请重新同步");
    }
  } else if (user && url) {
    const old = localStorage.getItem(legacy)?.split(",") || [];
    prefs.seed = kinds.filter((k) => old.includes(k));
    for (const k of prefs.seed) prefs.values[k] = true;
    store();
    localStorage.removeItem(legacy);
  }
  let stopped = false;
  let syncing = false;
  let again = false;
  function current() {
    return !stopped && get().url === url && get().user === user;
  }
  async function sync() {
    if (!current()) return;
    if (syncing) {
      again = true;
      return;
    }
    if (!url || !user || !navigator.onLine) {
      apply(prefs.values);
      return;
    }
    syncing = true;
    const sent = { ...prefs.changes };
    try {
      const { widgets } = await requestAccount("", "member/widgets", {
        changes: sent,
        seed: prefs.seed,
      });
      if (!current()) return;
      if (
        !widgets ||
        typeof widgets !== "object" ||
        Array.isArray(widgets) ||
        kinds.some((k) => k in widgets && typeof widgets[k] !== "boolean") ||
        Object.keys(sent).some((k) => widgets[k] !== sent[k])
      )
        throw Error();
      for (const k of Object.keys(sent))
        if (prefs.changes[k] === sent[k]) delete prefs.changes[k];
      prefs.seed = [];
      prefs.values = { ...valid(widgets), ...prefs.changes };
      store();
      status("");
    } catch {
      if (current()) status("小组件开关暂未同步，已保留本机设置。");
    } finally {
      syncing = false;
      if (current()) {
        apply(prefs.values);
        if (again) {
          again = false;
          void sync();
        }
      }
    }
  }
  return {
    start() {
      if (get().interval === 0) apply(prefs.values);
      else void sync();
    },
    record(kind: string, on: boolean) {
      if (!current() || !kinds.includes(kind)) return;
      prefs.values[kind] = on;
      prefs.changes[kind] = on;
      store();
      if (get().interval !== 0) void sync();
      else status("小组件开关已保存在本机，点击「立即同步」即可同步。");
    },
    sync,
    stop() {
      stopped = true;
    },
  };
}
