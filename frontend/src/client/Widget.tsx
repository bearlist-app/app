import { widgetSync } from "./widgetSync";
import { positionWidget } from "./widgetLayout";
import { useEffect, useRef, useState } from "react";
import {
  Flag,
  Check,
  CheckSquare,
  Square,
  Plus,
  ArrowUpRight,
  MoreHorizontal,
  Lock,
  Unlock,
  Settings,
  Power,
  ChevronDown,
  RefreshCw,
  ArrowLeft,
} from "lucide-react";
import { anniversaryDate, gap } from "./rules";
import { dateKey, make, labels, shift, day as parseDay } from "./model";
import { get, save, edit, subscribe, sync } from "./store";
import { native } from "./Integrations";

export const types: Record<string, string> = {
  task: "任务",
  calendar: "日历",
  matrix: "四象限",
  habit: "习惯",
  anniversary: "倒数纪念日",
};
const rt = (window as any).runtime;
export const bridge = (window as any).go?.main?.WidgetBridge;
type Action =
  | { kind: "open" | "sync" }
  | { kind: "ready"; page: string; prefs: WidgetPrefs }
  | { kind: "preferences"; patch: Partial<WidgetPrefs> }
  | { kind: "add"; title: string; page: string; date?: string }
  | { kind: "check"; id: string; checked: boolean; day: string };
function snapshot(today: string, page: string) {
  const { items, disk, url, busy, error, last } = get();
  const lists = items
    .filter((i) => i.kind === "list" && !i.deleted)
    .map((i) => ({ id: i.id, title: i.title }));
  const ids = new Set(lists.map((i) => i.id));
  if (
    !ids.has(page) &&
    !["today", "inbox", "habit", "calendar", "matrix", "anniversary"].includes(
      page,
    )
  )
    page = "inbox";
  const rows = items.filter(
    (i) =>
      !i.deleted &&
      !i.trash &&
      !i.isNote &&
      !i.done &&
      (page === "anniversary"
        ? i.kind === "anniversary"
        : page === "matrix"
          ? i.kind === "task"
          : page === "calendar"
            ? i.kind === "task" && !!i.date
            : page === "habit"
              ? i.kind === "habit"
              : i.kind === "task" &&
                (page === "today"
                  ? i.date && i.date <= today
                  : page === "inbox"
                    ? !ids.has(i.list || "")
                    : i.list === page)),
  );
  return {
    today,
    theme: document.documentElement.dataset.theme,
    disk,
    cloud: !!url,
    busy,
    error,
    last,
    lists,
    page,
    rows: rows.map((i) => ({
      id: i.id,
      title: i.title,
      date: i.kind === "anniversary" ? anniversaryDate(i, today) : i.date,
      quadrant:
        i.quadrant ||
        ((i.priority || 0) >= 2 ? 0 : 2) +
          (i.date && (i.endDate || i.date) <= today ? 1 : 2),
      time: i.time,
      checked: !!i.days?.includes(today),
      priority: i.priority || 0,
    })),
  };
}
type View = ReturnType<typeof snapshot>;
function commit(a: Action) {
  const today = dateKey(),
    items = get().items;
  if (a.kind === "sync") {
    void sync();
    return;
  }
  if (a.kind === "add" && a.title.trim()) {
    const list = items.find(
      (i) => i.kind === "list" && !i.deleted && i.id === a.page,
    );
    save([
      make("task", a.title.trim(), {
        list: list?.id || "inbox",
        date: a.page === "calendar" && a.date ? a.date : today,
      }),
      ...items,
    ]);
  } else if (a.kind === "check" && a.day === today) {
    const r = items.find(
      (i) => i.id === a.id && !i.deleted && !i.trash && !i.done && !i.isNote,
    );
    if (r?.kind === "task" && a.checked) edit(r.id, { done: true });
    if (r?.kind === "habit") {
      const days = new Set(r.days);
      if (a.checked) days.add(today);
      else days.delete(today);
      edit(r.id, { days: [...days].sort() });
    }
  }
}
// Install only in the main window. React's editor and the widget share all
// mutations, including history, recurrence, collaboration and reminders.
export function useWidget(
  notify: (s: string) => void,
  preview: (kind: string) => void,
) {
  const [, redraw] = useState(0);
  const publish = useRef<() => void>(() => {});
  function storePrefs(kind: string, patch: Partial<WidgetPrefs>) {
    const value = validPrefs({ ...parentPrefs(kind), ...patch });
    localStorage.setItem(parentKey(kind), JSON.stringify(value));
    redraw((n) => n + 1);
    publish.current();
  }
  function resetLayout() {
    localStorage.setItem(layoutKey, String(Date.now()));
    publish.current();
  }
  const [opened, setOpened] = useState<string[]>([]);
  const [pending, setPending] = useState<string[]>([]);
  const prefs = useRef<ReturnType<typeof widgetSync> | null>(null);
  const [syncStatus, setSyncStatus] = useState("");
  const running = useRef(new Set<string>());
  const changing = useRef(new Set<string>());
  function mark(kind: string, on: boolean) {
    if (on) running.current.add(kind);
    else running.current.delete(kind);
    setOpened((prev) =>
      on ? [...new Set([...prev, kind])] : prev.filter((k) => k !== kind),
    );
  }
  async function toggle(kind: string, on: boolean, userAction = true) {
    if (!native) {
      preview(kind);
      return;
    }
    if (changing.current.has(kind)) return;
    changing.current.add(kind);
    setPending((p) => [...p, kind]);
    try {
      if (on) await native.ShowWidget(kind);
      else await native.CloseWidget(kind);
      mark(kind, on);
      if (userAction) prefs.current?.record(kind, on);
    } catch (e) {
      notify(String(e));
    } finally {
      changing.current.delete(kind);
      setPending((p) => p.filter((k) => k !== kind));
    }
  }
  useEffect(() => {
    if (!native) return;
    const pages = new Map<string, string>();
    let day = dateKey();
    let queued = false;
    let publishing = Promise.resolve();
    function send() {
      day = dateKey();
      if (!pages.size || queued) return;
      queued = true;
      publishing = publishing
        .then(async () => {
          queued = false;
          await Promise.all(
            [...pages].map(([kind, page]) =>
              native.UpdateWidget(
                kind,
                JSON.stringify({
                  ...snapshot(day, page),
                  prefs: parentPrefs(kind),
                  layout: layoutRevision(),
                }),
              ),
            ),
          );
        })
        .catch((e) => notify(String(e)));
    }
    publish.current = send;
    const observe = new MutationObserver(send);
    observe.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-theme"],
    });
    const off = subscribe(send);
    const tick = setInterval(() => {
      if (day !== dateKey()) send();
    }, 10000);
    const action = rt.EventsOn("widget-action", (kind: string, raw: string) => {
      const a = JSON.parse(raw) as Action;
      if (a.kind === "preferences") {
        storePrefs(kind, a.patch);
        return;
      }
      if (a.kind === "ready") {
        // Import the old child-only options on first contact. On Windows
        // each widget has its own WebView profile.
        if (!localStorage.getItem(parentKey(kind))) storePrefs(kind, a.prefs);
        pages.set(kind, a.page);
        mark(kind, true);
      }
      commit(a);
      send();
    });
    const closed = rt.EventsOn(
      "widget-closed",
      (kind: string, error: boolean, userClosed: boolean) => {
        pages.delete(kind);
        mark(kind, false);
        if (userClosed) prefs.current?.record(kind, false);
        if (error) notify(types[kind] + "小组件已意外关闭，可重新打开");
      },
    );
    const kinds = Object.keys(types);
    const state = widgetSync(
      kinds,
      (values) => {
        for (const kind of kinds) {
          const on = values[kind] === true;
          if (on !== running.current.has(kind)) void toggle(kind, on, false);
        }
      },
      setSyncStatus,
    );
    prefs.current = state;
    state.start();
    window.addEventListener("bear-synced", state.sync);
    const tray = rt.EventsOn(
      "tray-widget",
      (kind: string) => void toggle(kind, !running.current.has(kind)),
    );
    return () => {
      state.stop();
      window.removeEventListener("bear-synced", state.sync);
      prefs.current = null;
      tray();
      publish.current = () => {};
      observe.disconnect();
      off();
      clearInterval(tick);
      action();
      closed();
    };
  }, [notify]);
  return {
    syncStatus,
    opened,
    pending,
    toggle,
    storePrefs,
    resetLayout,
    preferences: parentPrefs,
  };
}
export type WidgetControls = ReturnType<typeof useWidget>;

export const defaults = {
  locked: false,
  mode: "dark",
  opacity: 90,
  size: 15,
  dates: true,
};
export type WidgetPrefs = typeof defaults;
const layoutKey = "bear-widget-layout";
const layoutRevision = () => Number(localStorage.getItem(layoutKey)) || 0;
const parentKey = (kind: string) => "bear-widget-prefs-" + kind;

function validPrefs(p: Partial<WidgetPrefs>): WidgetPrefs {
  return {
    mode:
      p.mode && ["dark", "light", "theme"].includes(p.mode)
        ? p.mode
        : defaults.mode,
    size: p.size && [13, 15, 17, 19].includes(p.size) ? p.size : defaults.size,
    opacity:
      typeof p.opacity === "number" && p.opacity >= 35 && p.opacity <= 100
        ? p.opacity
        : defaults.opacity,
    dates: typeof p.dates === "boolean" ? p.dates : defaults.dates,
    locked: p.locked === true,
  };
}
function readPrefs(kind: string) {
  try {
    const p = JSON.parse(localStorage.getItem("bear-widget-" + kind) || "{}");
    return {
      ...validPrefs(p),
      page: typeof p.page === "string" ? p.page : "today",
    };
  } catch {
    return { ...defaults, page: "today" };
  }
}
function parentPrefs(kind: string) {
  try {
    return validPrefs(
      JSON.parse(localStorage.getItem(parentKey(kind)) || "null") ||
        readPrefs(kind),
    );
  } catch {
    return defaults;
  }
}
export function Widget({
  close,
  today,
  kind,
}: {
  close: () => void;
  today: string;
  kind: string;
}) {
  const [data, setData] = useState<View>();
  const [opt, update] = useState(() =>
    bridge ? readPrefs(kind) : { ...readPrefs(kind), ...parentPrefs(kind) },
  );
  const [selectedDate, pickDate] = useState("");
  const source = kind === "task" ? opt.page : kind;
  const [menu, toggle] = useState("");
  const [slot, setSlot] = useState<number>();
  const [layout, setLayout] = useState<number>();
  const locked = useRef(opt.locked);
  useEffect(() => {
    if (bridge) void bridge.Slot().then(setSlot);
  }, []);
  useEffect(() => {
    if (slot === undefined || layout === undefined) return;
    locked.current = opt.locked;
    return positionWidget(kind, slot, layout, opt.locked);
  }, [kind, slot, layout]);
  const [error, report] = useState("");
  const [status, info] = useState("");
  function change(p: Partial<typeof opt>) {
    update((old) => ({ ...old, ...p }));
    const { page, ...patch } = p;
    if (Object.keys(patch).length) {
      if (bridge) act({ kind: "preferences", patch });
      else
        localStorage.setItem(
          parentKey(kind),
          JSON.stringify(validPrefs({ ...opt, ...patch })),
        );
    }
  }
  function act(a: Action) {
    if (bridge)
      void bridge
        .Action(JSON.stringify(a))
        .catch((e: unknown) => report(String(e)));
    else commit(a);
  }
  useEffect(() => {
    if (!bridge) return;
    document.documentElement.classList.add("floating");
    return rt.EventsOn("widget-data", (raw: string) => {
      const v: View & { prefs: WidgetPrefs; layout: number } = JSON.parse(raw);
      setLayout(v.layout);
      update((old) => ({ ...old, ...validPrefs(v.prefs) }));
      document.documentElement.dataset.theme = v.theme;
      setData(v);
    });
  }, []);
  useEffect(() => {
    if (bridge) act({ kind: "ready", page: source, prefs: validPrefs(opt) });
  }, [source]);
  useEffect(() => {
    localStorage.setItem("bear-widget-" + kind, JSON.stringify(opt));
  }, [opt]);
  useEffect(() => {
    if (!bridge || locked.current === opt.locked) return;
    locked.current = opt.locked;
    const w = opt.locked ? window.innerWidth : 280,
      h = opt.locked ? window.innerHeight : 300;
    rt.WindowSetMinSize(w, h);
    rt.WindowSetMaxSize(opt.locked ? w : 4096, opt.locked ? h : 4096);
  }, [opt.locked]);
  useEffect(() => {
    const escape = (e: KeyboardEvent) => {
      if (e.key === "Escape") toggle("");
    };
    window.addEventListener("keydown", escape);
    return () => window.removeEventListener("keydown", escape);
  }, []);
  const state = bridge ? data : snapshot(today, source);
  const choices = [
    { id: "today", title: "今日" },
    { id: "inbox", title: "收集箱" },
    { id: "habit", title: "习惯" },
    ...(state?.lists || []),
  ];
  const page = state?.page || source;
  const label = choices.find((i) => i.id === page)?.title || "清单";
  const all = state?.rows || [];
  const day = state?.today || today;
  const date = selectedDate || day;
  const tasks =
    page === "calendar"
      ? all.filter((r) => r.date === date)
      : page === "anniversary"
        ? [...all].sort((a, b) => (a.date || "").localeCompare(b.date || ""))
        : all;
  const first = shift(date, -((parseDay(date).getDay() + 6) % 7));
  const row = (r: View["rows"][number]) => (
    <button
      key={r.id}
      className="widgetrow"
      aria-pressed={r.checked}
      onClick={() => act({ kind: "check", id: r.id, day, checked: !r.checked })}
    >
      {r.checked ? <CheckSquare /> : <Square color="var(--sub)" />}
      <span>{r.title}</span>
      {!!r.priority && page !== "habit" && (
        <span
          className="rowPriority"
          data-level={r.priority}
          title={labels[r.priority]}
          aria-label={labels[r.priority]}
        >
          <Flag size={15} fill="currentColor" />
        </span>
      )}
      {opt.dates && page !== "habit" && (
        <small className={r.date && r.date < day ? "overdue" : ""}>
          {r.date && r.date !== day
            ? +r.date.slice(5, 7) + "月" + +r.date.slice(8) + "日"
            : r.time}
        </small>
      )}
    </button>
  );

  useEffect(() => {
    if (!status || state?.busy) return;
    const id = setTimeout(() => info(""), 3000);
    return () => clearTimeout(id);
  }, [status, state?.busy]);
  return (
    <div
      className={"widget " + (opt.locked ? "locked" : "")}
      data-mode={opt.mode}
      style={
        {
          "--alpha": opt.opacity / 100,
          fontSize: opt.size,
        } as React.CSSProperties
      }
    >
      <div className="widgetHead">
        {menu === "options" ? (
          <button onClick={() => toggle("")}>
            <ArrowLeft />
            小组件选项
          </button>
        ) : kind !== "task" ? (
          <b className="widgetTitle">{types[kind]}</b>
        ) : (
          <button
            className="widgetTitle"
            title="切换清单"
            onClick={() => toggle("lists")}
          >
            <b>{label}</b>
            <ChevronDown size={16} />
          </button>
        )}
        <div className="grow" />
        {opt.locked && (
          <button title="解除锁定" onClick={() => change({ locked: false })}>
            <Lock size={15} />
          </button>
        )}
        <button
          className="widgetMore"
          aria-expanded={menu === "more"}
          title="小组件菜单"
          onClick={() => toggle("more")}
        >
          <MoreHorizontal />
        </button>
      </div>
      {menu === "options" ? (
        <div className="widgetOptions">
          <label>
            外观
            <select
              value={opt.mode}
              onChange={(e) => change({ mode: e.target.value })}
            >
              <option value="dark">深色</option>
              <option value="light">浅色</option>
              <option value="theme">跟随主窗口</option>
            </select>
          </label>
          <label>
            背景不透明度 <span>{opt.opacity}%</span>
          </label>
          <input
            aria-label="背景不透明度"
            type="range"
            min="35"
            max="100"
            step="5"
            value={opt.opacity}
            onChange={(e) => change({ opacity: +e.target.value })}
          />
          <label>
            字号
            <select
              value={opt.size}
              onChange={(e) => change({ size: +e.target.value })}
            >
              {[13, 15, 17, 19].map((v) => (
                <option key={v} value={v}>
                  {v} px
                </option>
              ))}
            </select>
          </label>
          {page !== "habit" && (
            <label>
              显示日期
              <input
                type="checkbox"
                checked={opt.dates}
                onChange={(e) => change({ dates: e.target.checked })}
              />
            </label>
          )}
          <button
            onClick={() => {
              change({ ...defaults, page: "today" });
              toggle("");
            }}
          >
            恢复默认设置
          </button>
          <button onClick={() => toggle("")}>完成</button>
        </div>
      ) : (
        <>
          {page === "calendar" && (
            <div className="widgetCal">
              <div>
                <button onClick={() => pickDate(shift(date, -7))}>上周</button>
                <input
                  type="date"
                  value={date}
                  aria-label="日历日期"
                  onChange={(e) => pickDate(e.target.value)}
                />
                <button onClick={() => pickDate(shift(date, 7))}>下周</button>
                <button onClick={() => pickDate("")}>今天</button>
              </div>
              <div>
                {Array.from("一二三四五六日").map((d, i) => {
                  const key = shift(first, i);
                  return (
                    <button
                      key={d}
                      aria-pressed={date === key}
                      data-event={all.some((r) => r.date === key)}
                      onClick={() => pickDate(key)}
                    >
                      <small>{d}</small>
                      {+key.slice(-2)}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
          {page !== "anniversary" && page !== "habit" && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const t = e.currentTarget.elements.namedItem(
                  "title",
                ) as HTMLInputElement;
                if (t.value.trim() && state) {
                  act({ kind: "add", title: t.value, page, date });
                  t.value = "";
                }
              }}
            >
              <button title="添加任务" disabled={!state}>
                <Plus />
              </button>
              <input
                autoComplete="off"
                disabled={!state}
                name="title"
                maxLength={500}
                placeholder="添加任务"
              />
            </form>
          )}
          {(error || state?.disk || status) && (
            <small role="status">
              {error ||
                state?.disk ||
                (state?.busy
                  ? "同步中…"
                  : state?.error ||
                    (state?.cloud && state.last
                      ? "上次同步 " + state.last
                      : status))}
            </small>
          )}
          <div className="widgetRows" key={page}>
            {page === "matrix" ? (
              <div className="widgetMatrix">
                {["重要且紧急", "重要不紧急", "紧急不重要", "不重要不紧急"].map(
                  (v, i) => (
                    <section key={v}>
                      <b>{v}</b>
                      {tasks.filter((r) => r.quadrant === i + 1).map(row)}
                    </section>
                  ),
                )}
              </div>
            ) : page === "anniversary" ? (
              tasks.map((r) => {
                const n = gap(day, r.date || day);
                return (
                  <div className="countRow" key={r.id}>
                    <div>
                      {r.title}
                      {opt.dates && <small>{r.date}</small>}
                    </div>
                    <b>
                      {n === 0
                        ? "今天"
                        : (n > 0 ? "还有 " : "已过 ") + Math.abs(n) + " 天"}
                    </b>
                  </div>
                );
              })
            ) : (
              tasks.map(row)
            )}
            {!tasks.length && page !== "matrix" && (
              <div className="widgetEmpty">
                <CheckSquare />
                {!state
                  ? "正在连接清单…"
                  : page === "habit"
                    ? "暂无习惯"
                    : page === "anniversary"
                      ? "暂无纪念日"
                      : "暂无待办"}
              </div>
            )}
          </div>
        </>
      )}
      {(menu === "lists" || menu === "more") && (
        <>
          <div className="widgetDismiss" onClick={() => toggle("")} />
          <div className={"widgetMenu " + menu}>
            {menu === "lists" ? (
              choices.map((i) => (
                <button
                  key={i.id}
                  onClick={() => {
                    change({ page: i.id });
                    toggle("");
                  }}
                >
                  <span>{i.title}</span>
                  {i.id === page && <Check size={15} />}
                </button>
              ))
            ) : (
              <>
                <button
                  onClick={() => {
                    act({ kind: "sync" });
                    toggle("");
                    info(
                      state?.cloud
                        ? "已请求同步"
                        : "已刷新本地清单 · 未连接云端",
                    );
                  }}
                >
                  <RefreshCw />
                  同步
                </button>
                <button onClick={() => toggle("options")}>
                  <Settings />
                  选项
                </button>
                <button
                  onClick={() => {
                    change({ locked: !opt.locked });
                    toggle("");
                  }}
                >
                  {opt.locked ? <Unlock /> : <Lock />}
                  {opt.locked ? "解锁" : "锁定"}
                </button>
                {bridge && (
                  <button
                    onClick={() => {
                      act({ kind: "open" });
                      toggle("");
                    }}
                  >
                    <ArrowUpRight />
                    打开主窗口
                  </button>
                )}
                <button title="退出小组件" onClick={close}>
                  <Power />
                  关闭
                </button>
              </>
            )}
          </div>
        </>
      )}
    </div>
  );
}
