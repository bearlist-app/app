import { SyncCursor } from "./delta";
import { extensionState, startExtensions } from "./extensionStore";
import { mobile, phoneStore } from "../mobile/mobile";
import { advance, activity, isTeam, instance } from "./rules";
import { change, merge, seed, day, type Item } from "./model";
type Bridge = {
  VisibleClientHeight?(): Promise<number>;
  ManualTransfers?(): Promise<boolean>;
  CheckUpdate(): Promise<string>;
  InstallUpdate(version: string): Promise<void>;
  AccountRequest(server: string, op: string, body: string): Promise<string>;
  Load(): Promise<string>;
  Save(s: string): Promise<void>;
  Cloud(): Promise<string[]>;
  Login(url: string, user: string, password: string): Promise<void>;
  LoginRemembered?(user: string, token: string): Promise<void>;
  ResumeLogin?(): Promise<boolean>;
  Logout(): Promise<void>;
  LegacyAvailable(): Promise<boolean>;
  LegacyData(): Promise<string>;
  FinishLegacyImport(): Promise<void>;
  Sync(raw: string): Promise<string>;
};
export const api = (window as Window & { go?: { main: { App: Bridge } } }).go
  ?.main.App;
export const manualTransfers =
  api?.ManualTransfers?.().catch(() => true) ?? Promise.resolve(false);
const storage = mobile ? phoneStore : api;
const encode = (items: Item[]) => JSON.stringify({ version: 1, items });
const decode = (s: string): Item[] => JSON.parse(s).items;
const listeners = new Set<() => void>();
let state = {
  ...extensionState(),
  teamEdits: [] as string[],
  items: [] as Item[],
  url: "",
  user: "",
  busy: false,
  interval: -1,
  manualOnly: false,
  last: "",
  error: "",
  disk: "",
  pending: false,
};
export function subscribe(fn: () => void) {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}
export const get = () => state;
export function set(p: Partial<typeof state>) {
  state = { ...state, ...p };
  listeners.forEach((f) => f());
}
let writing: Promise<void> | undefined;
let timer: number;
async function flush() {
  do {
    const snapshot = state.items;
    try {
      const raw = encode(snapshot);
      if (storage) await storage.Save(raw);
      else localStorage.setItem("preview", raw);
      set({ disk: "" });
    } catch (e) {
      set({ disk: "未保存 · " + String(e) });
      return;
    }
    if (snapshot === state.items) return;
  } while (true);
}
export function canEditTeam(item: Item) {
  return (
    state.member.allowed.team === true ||
    state.teamEdits.includes(item.kind === "list" ? item.id : item.list || "")
  );
}
export function save(items: Item[], dirty = true) {
  if (dirty && !state.member.allowed.team) {
    const locked = (item: Item) => isTeam(item) && !canEditTeam(item);
    const prior = new Map(
      state.items.filter(locked).map((item) => [item.id, item]),
    );
    const next = items.filter(locked);
    if (
      prior.size !== next.length ||
      next.some((item) => prior.get(item.id)?.rev !== item.rev)
    ) {
      window.dispatchEvent(
        new CustomEvent("bear-error", {
          detail: "共享协作需要 VIP，已有清单仅供查看",
        }),
      );
      return;
    }
  }
  set({ items, pending: dirty || state.pending });
  if (!writing)
    writing = flush().finally(() => {
      writing = undefined;
    });
  if (dirty && state.url && state.interval === -1) {
    clearTimeout(timer);
    timer = window.setTimeout(sync, 2200);
  }
}
export function edit(id: string, fields: Partial<Item>) {
  const old = state.items.find((r) => r.id === id);
  if (!old) return;
  if (
    old.kind === "task" &&
    fields.list &&
    fields.list !== old.list &&
    (isTeam(old) || fields.list.startsWith("team:"))
  )
    throw Error("协作与个人清单之间不能直接移动任务");
  const author = isTeam(old)
    ? localStorage.getItem("bear-team-user") || "成员"
    : state.user || "本机";
  const updates = { ...fields, history: activity(old, fields, author) };
  if (fields.done !== undefined)
    updates.completedAt = fields.done ? Date.now() : 0;
  if (fields.date !== undefined && fields.date !== old.date) {
    updates.anchor = fields.date ? day(fields.date).getDate() : 0;
    if (!fields.date)
      Object.assign(updates, {
        endDate: "",
        time: "",
        end: "",
        repeat: "",
        alerts: [],
        persistent: false,
        reminder: "",
      });
    else if (old.date && old.endDate && fields.endDate === undefined)
      updates.endDate = instance(old, fields.date).endDate;
  }
  if (fields.time === "")
    Object.assign(updates, {
      end: "",
      alerts: [],
      persistent: false,
      reminder: "",
    });
  const row = change(old, updates);
  if (row.endDate && row.endDate < (row.date || "")) row.endDate = row.date;
  if (
    row.end &&
    (!row.time ||
      ((row.endDate || "") <= (row.date || "") && row.end <= row.time))
  )
    row.end = "";
  const items = state.items.map((r) => (r.id === id ? row : r));
  if (fields.done && !old.done && row.date && row.repeat) {
    const date = advance(row.date, row.repeat, row.anchor);
    const nextID = row.id.split("~")[0] + "~" + date;
    if (!items.some((t) => t.id === nextID)) {
      items.unshift(
        change(row, {
          ...instance(row, date),
          anchor: row.anchor || day(row.date).getDate(),
          id: nextID,
          created: Date.now(),
          done: false,
          completedAt: 0,
          history: [],
          comments: [],
          stage: "todo",
        }),
      );
    }
  }
  save(items);
}
export async function requestAccount(
  server: string,
  op: string,
  data: object = {},
) {
  if (!storage?.AccountRequest) throw Error("请升级小熊日程客户端");
  const reply = JSON.parse(
    await storage.AccountRequest(server, op, JSON.stringify(data)),
  );
  if (reply.error) throw Error(reply.error);
  return reply;
}
export async function resumeLogin() {
  if (mobile && location.hash.startsWith("#bear-code=")) return false;
  return (await storage?.ResumeLogin?.().catch(() => false)) ?? false;
}
export async function login(
  url: string,
  user: string,
  password: string,
  original?: string,
  remember = false,
) {
  if (!storage) throw Error("无法打开客户端");
  if (mobile) await phoneStore.Login(url, user, password, original, remember);
  else if (remember && api?.LoginRemembered)
    await api.LoginRemembered(user, password);
  else await storage.Login(url, user, password);
  localStorage.setItem("bear-login", JSON.stringify({ user }));
}
const cursor = new SyncCursor();
let periodic = 0,
  failures = 0,
  lastAttempt = 0;
function tick() {
  if (!state.interval) return;
  const delay = Math.max(state.interval, 1) * 60000;
  periodic = window.setTimeout(
    async () => {
      if (navigator.onLine && (!mobile || !document.hidden)) await sync();
      clearTimeout(periodic);
      tick();
    },
    Math.max(delay, Math.min(300000, 15000 * 2 ** failures)) *
      (0.9 + Math.random() * 0.2),
  );
}
function scheduleKey() {
  return "bear-frequency:" + JSON.stringify([state.url, state.user]);
}
export function schedule(minutes: number) {
  if (state.manualOnly) minutes = 0;
  if (![-1, 0, 1, 5, 15, 30, 60].includes(minutes)) minutes = -1;
  clearTimeout(periodic);
  clearTimeout(timer);
  set({ interval: minutes });
  localStorage.setItem(scheduleKey(), String(minutes));
  tick();
}
function auto() {
  if (
    state.interval === -1 &&
    (state.pending || Date.now() - lastAttempt > 15000)
  ) {
    clearTimeout(timer);
    timer = window.setTimeout(sync, 250 + Math.random() * 2000);
  }
}
export async function prepareUpdate() {
  while (writing) await writing;
  if (state.disk) throw Error(state.disk);
  if (state.busy) throw Error("请等待同步结束");
}
export async function logout() {
  if (state.busy) throw Error("请等待同步结束");
  await writing;
  if (state.disk) throw Error(state.disk);
  clearTimeout(timer);
  clearTimeout(periodic);
  cursor.reset();
  if (navigator.onLine)
    await requestAccount("", "member/logout").catch(() => {});
  await storage?.Logout();
  location.reload();
}
export async function importLocal() {
  if (!api) return;
  const legacy = decode(await api.LegacyData());
  save(
    merge(
      state.items,
      legacy.filter((r) => !isTeam(r) && !r.demo),
    ),
  );
  await writing;
  if (state.disk) throw Error(state.disk);
  await api.FinishLegacyImport();
}
export async function sync() {
  if (!storage || !state.url || state.busy) return;
  lastAttempt = Date.now();
  set({ busy: true, error: "" });
  try {
    await writing;
    if (state.disk) throw Error(state.disk);
    const snapshot = state.items;
    const local = snapshot.filter((r) => !r.demo && !isTeam(r));
    const scope = scheduleKey();
    const delta =
      typeof storage.AccountRequest === "function"
        ? await cursor.exchange(scope, local, (request) =>
            requestAccount("", "sync/changes", request),
          )
        : undefined;
    const remote = delta ?? decode(await storage.Sync(encode(local)));
    if (scope !== scheduleKey()) {
      cursor.reset();
      return;
    }
    const dirty = snapshot !== state.items;
    set({ pending: dirty });
    if (remote !== local)
      save(
        merge(
          state.items,
          remote.filter((r) => !isTeam(r)),
        ),
        dirty,
      );
    await writing;
    if (state.disk) throw Error(state.disk);
    failures = 0;
    if (api) window.dispatchEvent(new Event("bear-synced"));
    set({ last: new Date().toLocaleTimeString("zh-CN", { hour12: false }) });
  } catch (e) {
    failures = Math.min(5, failures + 1);
    set({ error: String(e) });
  } finally {
    set({ busy: false });
    if (state.pending && state.interval === -1 && !failures) auto();
  }
}
export async function init() {
  const raw = storage ? await storage.Load() : localStorage.getItem("preview");
  if (raw) set({ items: decode(raw) });
  else save(storage ? [] : seed(), false);
  if (!storage) return;
  try {
    const [url, user] = await storage.Cloud();
    set({ url, user, manualOnly: await manualTransfers });
    startExtensions();
    schedule(Number(localStorage.getItem(scheduleKey()) ?? "-1"));
    if (state.interval !== 0) void sync();
  } catch (e) {
    set({ error: String(e) });
  }
  window.addEventListener("online", auto);
  window.addEventListener("focus", auto);
  if (mobile)
    document.addEventListener("visibilitychange", () => {
      if (!document.hidden) auto();
    });
}
