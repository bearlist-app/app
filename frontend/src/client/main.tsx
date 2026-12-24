import { useEffect, useState, useSyncExternalStore } from "react";
import { Updates, startUpdates } from "./Updates";
import { createRoot } from "react-dom/client";
import {
  ArrowDownWideNarrow,
  CalendarDays,
  CalendarRange,
  CalendarCheck,
  CheckCircle2,
  Cloud,
  CloudOff,
  Hash,
  Inbox,
  Menu,
  ScanLine,
  UserPlus,
  MoreHorizontal,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Settings2,
  Trash2,
  X,
} from "lucide-react";
import { modKey, dateKey, pretty, shift, type Item } from "./model";
import { init, get, subscribe, sync, save, api, resumeLogin } from "./store";
import { Group, Empty, Quick } from "./Views";
import { Editor, Pick } from "./Editor";
import { Dialog, ListForm } from "./Dialogs";
import { Settings } from "./Settings";
import "@fontsource-variable/noto-sans-sc";
import "@fontsource-variable/noto-serif-sc";
import "./style.css";
import {
  LayoutGrid,
  Columns3,
  Grid2X2,
  Flame,
  CalendarHeart,
  NotebookPen,
  Copy,
  Filter,
  Palette,
  History,
} from "lucide-react";
import { Planner } from "./Planner";
import {
  extensionModules,
  ExtensionView,
  ExtensionBadge,
  startWorkspace,
  plannerShortcut,
} from "./extensions";

import { Widget, bridge, useWidget } from "./Widget";
import { Personal } from "./Personal";
import { startCalendar } from "./Integrations";
import { Appearance } from "./Appearance";
import { Activity } from "./Advanced";
import "./themes.css";
import "./desktop.css";

import { InviteOwner, JoinList } from "./Invitations";
import { captureInvite, consumeInvite } from "./inviteLink";
import { useTeam } from "./Team";
import { canEditTeam } from "./store";
import { Login } from "./Login";
import { PhonePairing, readPairLink } from "./Pairing";
import { mobile } from "../mobile/mobile";
import "../mobile/mobile.css";
import "./settings.css";
import { checkFontWeights } from "./fontSupport";
void checkFontWeights()
  .catch(() => {})
  .finally(() => {
    document.documentElement.dataset.fontChecked = "true";
  });
const allModules = [
  ["board", "看板", Columns3],
  ["matrix", "四象限", Grid2X2],
  ["habit", "习惯", Flame],
  ["anniversary", "纪念日", CalendarHeart],
  ["notes", "笔记", NotebookPen],
  ["template", "模板", Copy],
  ["filter", "过滤器", Filter],
  ...extensionModules,
  ["activity", "清单动态", History],
  ["appearance", "外观主题", Palette],
] as const;
const modules = allModules.filter(([key]) =>
  mobile ? key !== "integrations" : key !== "appearance",
);
const runtime = (window as any).runtime;

const nav = [
  ["inbox", "收集箱", Inbox, "#597cf1"],
  ["today", "今天", CalendarCheck, "#526ff2"],
  ["week", "最近 7 天", CalendarRange, "#2cb58d"],
  ["calendar", "日历", CalendarDays, "#ed8c54"],
  ["done", "已完成", CheckCircle2, "#8793a7"],
  ["trash", "垃圾桶", Trash2, "#8793a7"],
] as const;
function App() {
  useEffect(() => {
    const getHeight = api?.VisibleClientHeight;
    if (!getHeight) return;
    const root = document.documentElement.style;
    let request = 0;
    let frame = 0;
    const measure = () => {
      const id = ++request;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(async () => {
        const pixels = await getHeight().catch(() => 0);
        if (id !== request) return;
        const height = Math.floor(pixels / window.devicePixelRatio);
        if (height > 0 && height < window.innerHeight)
          root.setProperty("--client-height", height + "px");
        else root.removeProperty("--client-height");
      });
    };
    measure();
    window.addEventListener("resize", measure);
    window.addEventListener("focus", measure);
    document.addEventListener("visibilitychange", measure);
    return () => {
      request++;
      cancelAnimationFrame(frame);
      window.removeEventListener("resize", measure);
      window.removeEventListener("focus", measure);
      document.removeEventListener("visibilitychange", measure);
      root.removeProperty("--client-height");
    };
  }, []);
  const [scan, setScan] = useState<string | null>(null);
  const team = useTeam();
  useEffect(() => {
    if (!mobile) return;
    const receive = () => {
      const invite = captureInvite();
      if (invite) {
        consumeInvite();
        setScan(null);
        show("join:" + invite);
        return;
      }
      const id = readPairLink(location.href);
      if (!id) return;
      history.replaceState(null, "", "/app");
      setScan((current) => current ?? id);
    };
    receive();
    window.addEventListener("hashchange", receive);

    return () => window.removeEventListener("hashchange", receive);
  }, []);
  const s = useSyncExternalStore(subscribe, get);
  const [widget, mini] = useState("");
  const [notice, notify] = useState("");
  const widgets = useWidget(notify, (kind) => {
    show("");
    mini(kind);
  });
  const [voiceSetup, setVoiceSetup] = useState(false);
  const [view, setView] = useState("today"),
    [q, query] = useState(""),
    [modal, show] = useState(() => {
      const code = consumeInvite();
      return code ? "join:" + code : "";
    }),
    [menu, setMenu] = useState(false);
  const [today, setToday] = useState(dateKey());
  const [sort, order] = useState("new"),
    [hide, toggle] = useState(false),
    [more, setMore] = useState(false);
  const [id, select] = useState(() =>
    window.innerWidth > 1060
      ? s.items.find(
          (r) =>
            r.kind === "task" &&
            !r.trash &&
            !r.deleted &&
            !r.done &&
            r.date === today,
        )?.id || ""
      : "",
  );
  const lists = s.items
    .filter((r) => r.kind === "list" && !r.deleted)
    .sort((a, b) => a.created - b.created);
  const tasks = s.items.filter((r) => r.kind === "task" && !r.deleted);
  const known = new Set(lists.map((l) => l.id));
  const folder = (r: Item) => (r.list && known.has(r.list) ? r.list : "inbox");
  const active = lists.find((l) => l.id === view);
  const owner =
    active &&
    team.rooms.find((room) => room.id === active.id && room.owner === s.user);
  const waiting = team.invites.filter(
    (i) =>
      i.status === "pending" || i.status === "rejected" || i.applicants?.length,
  );
  const search = q.trim().toLowerCase();
  const page = search ? "search" : view;
  const tool = modules.find((m) => m[0] === page);
  const special = (!!tool && page !== "notes") || page === "calendar";
  const regular = tasks.filter((t) => !t.trash && !t.isNote);
  function launch(k: string) {
    show("");
    setMenu(false);
    if (k === "appearance") show("appearance");
    else go(k);
  }
  function go(to: string) {
    setVoiceSetup(false);
    setView(to);
    query("");
    select("");
    setMenu(false);
    setMore(false);
  }
  function open(v: string) {
    select(v);
    setMenu(false);
    setMore(false);
  }
  const weekEnd = shift(today, 7);
  function matches(r: Item, v: string) {
    if (v === "trash") return r.trash;
    if (r.trash) return false;
    if (v === "notes") return !!r.isNote;
    if (r.isNote && v !== "search" && !known.has(v)) return false;
    switch (v) {
      case "search":
        return [r.title, r.tag, r.note, ...(r.steps || []).map((t) => t.title)]
          .join(" ")
          .toLowerCase()
          .includes(search);
      case "today":
        return r.date === today || (!r.done && r.date && r.date < today);
      case "week":
        return r.date && (r.endDate || r.date) >= today && r.date < weekEnd;
      case "calendar":
        return !!r.date;
      case "done":
        return r.done;
      default:
        return folder(r) === v;
    }
  }
  const title = search
    ? "搜索结果"
    : tool?.[1] || active?.title || nav.find((n) => n[0] === view)?.[1];
  const selected = tasks.find((r) => r.id === id);
  const rows = (special ? [] : tasks)
    .filter((r) => matches(r, page))
    .sort((a, b) => {
      const recent = b.created - a.created;
      if (sort === "priority")
        return (b.priority || 0) - (a.priority || 0) || recent;
      if (sort === "date" || page === "calendar")
        return (
          ((a.date || "z") + (a.time || "z")).localeCompare(
            (b.date || "z") + (b.time || "z"),
          ) || recent
        );
      return recent;
    });
  const done = rows.filter((r) => r.done),
    todo = rows.filter((r) => !r.done);
  const group = (key: string, items: Item[], red = false) => (
    <Group
      key={key}
      title={key}
      rows={items}
      today={today}
      lists={lists}
      selected={id}
      open={open}
      showToday={page === "inbox" || !!active}
      red={red}
    />
  );
  const allDone = page === "done" || page === "trash";
  const quick =
    !allDone &&
    !search &&
    !special &&
    (!active?.id.startsWith("team:") || canEditTeam(active));
  const counts = new Map<string, number>();
  for (const r of tasks)
    if (!r.trash && !r.done && (!r.isNote || known.has(r.list || ""))) {
      const k = folder(r);
      counts.set(k, (counts.get(k) || 0) + 1);
    }
  function navRow([key, label, Icon, color]: readonly [
    string,
    string,
    typeof Hash,
    string,
  ]) {
    const count =
      key === "today" || key === "week"
        ? tasks.filter((r) => !r.done && matches(r, key)).length
        : counts.get(key) || 0;
    return (
      <button
        key={key}
        className={"nav " + (page === key ? "on" : "")}
        onClick={() => go(key)}
      >
        <Icon color={color} />
        <span>{label}</span>
        {!!count && !["calendar", "done", "trash"].includes(key) && (
          <small>{count}</small>
        )}
      </button>
    );
  }
  useEffect(() => {
    const timer = setInterval(() => setToday(dateKey()), 15000);
    return () => clearInterval(timer);
  }, []);
  useEffect(() => {
    if (!title) go("inbox");
    function key(e: KeyboardEvent) {
      if (e.key === "Escape") {
        if (modal) show("");
        else if (more) setMore(false);
        else if (menu) setMenu(false);
        else if (id) select("");
        else query("");
        return;
      }
      if (modal || !(e.ctrlKey || e.metaKey)) return;
      const k = e.key.toLowerCase();
      if (k === "n" || k === "k") {
        e.preventDefault();
        if (k === "k") setMenu(true);
        else if (
          !quick &&
          !["board", "calendar", "matrix"].includes(page) &&
          !plannerShortcut(page)
        )
          go("inbox");
        if (k === "n") {
          select("");
          setMenu(false);
        }
        requestAnimationFrame(() =>
          document.getElementById(k === "n" ? "quick" : "search")?.focus(),
        );
      }
    }
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });
  useEffect(() => {
    const off = runtime?.EventsOn("tray-new", () => {
      mini("");
      show("");
      go("today");
      setTimeout(() => document.getElementById("quick")?.focus(), 80);
    });
    const failure = runtime?.EventsOn("push-error", notify);
    const listener = (e: Event) => notify((e as CustomEvent).detail);
    window.addEventListener("bear-error", listener);
    return () => {
      off?.();
      failure?.();
      window.removeEventListener("bear-error", listener);
    };
  }, []);
  if (widget)
    return <Widget kind={widget} today={today} close={() => mini("")} />;
  return (
    <div
      className={"app " + (menu ? "menu " : "") + (selected ? "detail" : "")}
    >
      {mobile && scan !== null && (
        <PhonePairing
          onInvite={(code) => {
            setScan(null);
            show("join:" + code);
          }}
          initial={scan}
          close={() => setScan(null)}
        />
      )}
      {menu && <div className="veil" onClick={() => setMenu(false)} />}
      <nav>
        <div className="brand">
          <img src="/bear-192.png" alt="" />
          小熊日程
        </div>
        <div className="search">
          <Search size={16} />
          <input
            id="search"
            placeholder="搜索"
            value={q}
            onChange={(e) => {
              query(e.target.value);
              select("");
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") setMenu(false);
            }}
          />
          {q ? (
            <button title="清除搜索" onClick={() => query("")}>
              <X size={15} />
            </button>
          ) : (
            <kbd>{modKey} K</kbd>
          )}
        </div>
        <div className="links">
          {nav.slice(0, 4).map(navRow)}
          {navRow(["board", "看板", Columns3, "#9771d9"])}
          {navRow(["habit", "习惯", Flame, "#ed7a53"])}
          <button
            className={
              "nav " + (tool && !["board", "habit"].includes(page) ? "on" : "")
            }
            title="全部功能"
            onClick={() => show("tools")}
          >
            <LayoutGrid />
            <span>全部功能</span>
          </button>
          <hr />
          <div className="caption">
            清单
            <button
              className="invJoin"
              onClick={() => {
                setMenu(false);
                show("join:");
              }}
            >
              加入清单
            </button>
            <button
              className="icon"
              title="新建清单"
              onClick={() => show("new")}
            >
              <Plus />
            </button>
          </div>
          {waiting.map((i) => (
            <button
              key={i.id}
              className="nav invWaiting"
              onClick={() => {
                setMenu(false);
                show(
                  i.status === "owner" ? "invite:" + i.id : "join:" + i.code,
                );
              }}
            >
              <UserPlus size={16} />
              <span>
                {i.status === "owner"
                  ? i.applicants?.length + " 条加入申请"
                  : i.status === "pending"
                    ? "等待审批"
                    : "未通过"}{" "}
                · {i.title}
              </span>
            </button>
          ))}
          {lists.map((l) => (
            <div className="listnav" key={l.id}>
              {navRow([l.id, l.title, Hash, l.color || ""])}
              <button
                className="icon pencil"
                title={"编辑" + l.title}
                onClick={() => show(l.id)}
              >
                <Pencil size={15} />
              </button>
            </div>
          ))}
          <hr />
          {nav.slice(4).map(navRow)}
        </div>
        <div className="bottom">
          <button
            title={s.error || "云同步"}
            onClick={() => show("settings")}
            className={s.error ? "danger" : ""}
          >
            {s.error ? <CloudOff /> : <Cloud />}
            {s.error
              ? "同步失败"
              : !s.url
                ? "仅本机"
                : s.busy
                  ? "正在同步"
                  : s.pending
                    ? "等待同步"
                    : "已同步"}
          </button>
          {s.url && (
            <button
              className="icon"
              title="立即同步"
              onClick={sync}
              disabled={s.busy}
            >
              <RefreshCw size={15} />
            </button>
          )}
          <div className="grow" />
          <button
            className="icon"
            title="外观主题"
            onClick={() => show("appearance")}
          >
            <Palette />
          </button>
          <button
            className="icon"
            title="设置"
            onClick={() => show("settings")}
          >
            <Settings2 size={20} />
          </button>
        </div>
      </nav>
      <main>
        <header className="head">
          <button
            className="icon hamburger"
            title="导航"
            onClick={() => setMenu(true)}
          >
            <Menu />
          </button>
          <h1>{title}</h1>
          {owner && (
            <button
              className="invHead"
              aria-label="邀请成员"
              title="邀请成员"
              onClick={() => show("invite:" + owner.id)}
            >
              <UserPlus size={17} />
              <span>邀请成员</span>
              {team.invites.find((i) => i.id === owner.id)?.applicants
                ?.length || null}
            </button>
          )}
          {page === "today" && <span>{pretty(today)}</span>}
          <div className="grow" />
          {mobile && (
            <button
              className="icon phoneScanner"
              title="扫一扫"
              aria-label="扫一扫"
              onClick={() => setScan("")}
            >
              <ScanLine />
            </button>
          )}
          {!special && (
            <Pick
              value={sort}
              onChange={order}
              label="排序"
              options={[
                ["new", "创建时间"],
                ["date", "截止日期"],
                ["priority", "优先级"],
              ]}
            >
              <ArrowDownWideNarrow size={20} />
            </Pick>
          )}
          {!allDone && !special && (
            <button
              className="icon"
              title="更多"
              onClick={() => setMore(!more)}
            >
              <MoreHorizontal size={22} />
            </button>
          )}
          {more && (
            <>
              <div className="dismiss" onClick={() => setMore(false)} />
              <div className="popup">
                <button
                  onClick={() => {
                    toggle(!hide);
                    setMore(false);
                  }}
                >
                  {hide ? "显示" : "隐藏"}已完成任务
                </button>
                {active && (
                  <button
                    onClick={() => {
                      show(active.id);
                      setMore(false);
                    }}
                  >
                    编辑清单
                  </button>
                )}
              </div>
            </>
          )}
        </header>
        {notice && (
          <button className="danger" onClick={() => notify("")}>
            {notice} ×
          </button>
        )}
        {s.disk && (
          <button className="danger" onClick={() => save(s.items)}>
            {s.disk} · 重试
          </button>
        )}
        {quick && (
          <Quick
            key={"quick-" + view}
            configureAI={() => {
              go("assistant");
              setVoiceSetup(true);
            }}
            note={page === "notes"}
            today={today}
            list={active?.id || "inbox"}
            open={open}
          />
        )}
        <div className="scroll" key={page}>
          {extensionModules.some(([key]) => key === page) ? (
            <ExtensionView
              invite={(id) => show("invite:" + id)}
              voiceSetup={voiceSetup}
              page={page}
              rows={regular}
              lists={lists}
              open={open}
              today={today}
              selected={id}
            />
          ) : ["calendar", "matrix", "board"].includes(page) ? (
            <Planner
              page={page}
              rows={regular}
              lists={lists}
              open={open}
              today={today}
              selected={id}
            />
          ) : page === "activity" ? (
            <Activity lists={lists} open={open} />
          ) : special ? (
            <Personal
              page={page}
              open={open}
              selected={id}
              lists={lists}
              today={today}
            />
          ) : (
            <>
              {allDone ? (
                group(page === "done" ? "已完成" : "已删除", rows)
              ) : (
                <>
                  {page === "today" ? (
                    <>
                      {group(
                        "已过期",
                        todo.filter((t) => (t.endDate || t.date || "") < today),
                        true,
                      )}
                      {group(
                        "待办",
                        todo.filter(
                          (t) => (t.endDate || t.date || "") >= today,
                        ),
                      )}
                    </>
                  ) : page === "week" ? (
                    Array.from({ length: 7 }, (_, i) => {
                      const d = shift(today, i);
                      return group(
                        (i === 0 ? "今天 · " : i === 1 ? "明天 · " : "") +
                          pretty(d),
                        todo.filter(
                          (t) =>
                            t.date === d ||
                            (i === 0 && t.date && t.date < today),
                        ),
                      );
                    })
                  ) : (
                    group(page === "notes" ? "笔记" : "待办", todo)
                  )}
                  {!hide && group("已完成", done)}
                </>
              )}
              {(!rows.length || (!allDone && hide && !todo.length)) && (
                <Empty
                  text={
                    search
                      ? "没有匹配的任务"
                      : page === "trash"
                        ? "垃圾桶是空的"
                        : page === "done"
                          ? "暂无已完成任务"
                          : "暂无待办任务"
                  }
                />
              )}
            </>
          )}
        </div>
      </main>
      {mobile && (
        <div className="phoneTabs" role="navigation" aria-label="底部导航">
          {(
            [
              ["today", "今天", CalendarCheck],
              ["inbox", "收集箱", Inbox],
              ["calendar", "日历", CalendarDays],
              ["habit", "习惯", Flame],
              ["tools", "更多", LayoutGrid],
            ] as const
          ).map(([k, t, I]) => (
            <button
              key={k}
              aria-current={page === k ? "page" : undefined}
              onClick={() => (k === "tools" ? show("tools") : go(k))}
            >
              <I />
              {t}
            </button>
          ))}
        </div>
      )}
      {selected && (
        <Editor
          key={id}
          r={selected}
          today={today}
          open={open}
          lists={lists}
          close={() => select("")}
        />
      )}
      {modal && (
        <Dialog
          settings={modal === "settings" && !mobile}
          close={() => show("")}
        >
          {modal.startsWith("invite:") ? (
            <InviteOwner id={modal.slice(7)} />
          ) : modal.startsWith("join:") ? (
            <JoinList
              key={modal}
              initial={modal.slice(5)}
              open={(id) => {
                show("");
                go(id);
              }}
              close={() => show("")}
            />
          ) : modal === "tools" ? (
            <>
              <h2>全部功能</h2>
              <div className="toolsGrid">
                <button onClick={() => show("join:")}>
                  <UserPlus />
                  加入清单
                </button>
                {mobile && (
                  <button
                    onClick={() => {
                      show("");
                      setScan("");
                    }}
                  >
                    <ScanLine />
                    扫一扫
                  </button>
                )}
                {mobile && (
                  <button onClick={() => show("settings")}>
                    <Settings2 />
                    设置与同步
                  </button>
                )}
                {modules.map(([k, t, I]) => (
                  <button
                    key={k}
                    className={page === k ? "on" : ""}
                    onClick={() => launch(k)}
                  >
                    <I />
                    {t}
                    <ExtensionBadge page={k} />
                  </button>
                ))}
              </div>
            </>
          ) : modal === "appearance" ? (
            <Appearance />
          ) : modal === "settings" ? (
            <Settings widgets={widgets} />
          ) : (
            <ListForm
              join={() => show("join:")}
              list={lists.find((l) => l.id === modal)}
              close={() => show("")}
              go={go}
            />
          )}
        </Dialog>
      )}
    </div>
  );
}
const root = createRoot(document.getElementById("root")!);
if (bridge)
  void bridge
    .Kind()
    .then((kind: string) =>
      root.render(
        <Widget kind={kind} close={() => runtime.Quit()} today={dateKey()} />,
      ),
    );
else if (mobile || api) {
  captureInvite();
  if (mobile) window.addEventListener("hashchange", captureInvite);
  startUpdates();
  root.render(
    <p role="status" className="restoringLogin">
      正在检查登录状态…
    </p>,
  );
  void resumeLogin().then((restored) => {
    if (restored) return start();
    root.render(
      <>
        <Login ready={start} />
        <Updates notice />
      </>,
    );
  });
} else void start();
async function start() {
  window.removeEventListener("hashchange", captureInvite);
  try {
    await init();
    void startWorkspace();
    startCalendar();
    root.render(
      <>
        <App />
        <Updates notice />
      </>,
    );
  } catch (e) {
    root.render(<p>无法读取本地任务，已停止写入。{String(e)}</p>);
  }
}
