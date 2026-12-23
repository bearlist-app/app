import { useState, useSyncExternalStore } from "react";
import {
  Users,
  UserPlus,
  RefreshCw,
  MessageSquare,
  Send,
  Plus,
  X,
  UserRoundCheck,
  History,
} from "lucide-react";
import { make, uid, type Item } from "./model";
import { api, get, edit, save, subscribe } from "./store";
import { isTeam } from "./rules";
import "./team.css";

type Room = {
  id: string;
  owner: string;
  members: string[];
  activity: NonNullable<Item["history"]>;
};
type Response = { rooms: Room[]; user: string; items: Item[] };
type Bridge = {
  TeamAccount(): Promise<string[]>;
  TeamLogin(url: string, user: string, password: string): Promise<string>;
  TeamSync(raw: string): Promise<string>;
};
const bridge = api as unknown as Bridge | undefined;
const empty = {
  url: "",
  user: "",
  rooms: [] as Room[],
  busy: false,
  last: "",
  error: "",
};
let state = { ...empty };
const listeners = new Set<() => void>();
function listen(fn: () => void) {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}
function useTeam() {
  return useSyncExternalStore(listen, () => state);
}
function set(fields: Partial<typeof state>) {
  state = { ...state, ...fields };
  listeners.forEach((fn) => fn());
}
function shared() {
  return get().items.filter(
    (r) => isTeam(r) && (r.kind === "task" || r.kind === "list"),
  );
}
let sent = new Map<string, string>();
let delay: number;
let started = false;
function schedule() {
  clearTimeout(delay);
  delay = window.setTimeout(() => void run(), 1800);
}
function apply(response: Response, snapshot: Item[], url: string) {
  const { rooms, items, user } = response;
  const remote = new Map(items.map((r) => [r.id, r]));
  const allowed = new Set(rooms.map((r) => r.id));
  const before = new Map(snapshot.map((r) => [r.id, r.rev]));
  sent = new Map(items.map((r) => [r.id, r.rev]));
  const merged: Item[] = [];
  let changed = false,
    pending = false;
  for (const r of get().items) {
    if (!isTeam(r) || (r.kind !== "task" && r.kind !== "list")) {
      merged.push(r);
      continue;
    }
    const received = remote.get(r.id);
    remote.delete(r.id);
    if (!allowed.has(r.kind === "list" ? r.id : r.list || "")) {
      changed = true;
      continue;
    }
    // Local edits made while waiting for the HTTP response go in the next batch.
    if (
      (before.get(r.id) !== r.rev ||
        (!get().member.allowed.team && r.updated > (received?.updated ?? 0))) &&
      !received?.deleted
    ) {
      merged.push(r);
      pending = true;
      continue;
    }
    if (!received) {
      merged.push(r);
      sent.delete(r.id);
      pending = true;
      continue;
    }
    if (
      received.rev === r.rev &&
      received.assignee === r.assignee &&
      JSON.stringify(received.comments) === JSON.stringify(r.comments) &&
      JSON.stringify(received.history) === JSON.stringify(r.history)
    ) {
      merged.push(r);
      continue;
    }
    changed = true;
    merged.push(received);
  }
  if (changed || remote.size) save([...merged, ...remote.values()], false);
  if (pending && get().member.allowed.team) schedule();
  if (user) localStorage.setItem("bear-team-user", user);
  else localStorage.removeItem("bear-team-user");
  set({
    rooms,
    user,
    url,
    last: user ? new Date().toLocaleTimeString("zh-CN", { hour12: false }) : "",
    error: "",
  });
}
async function login(url: string, user = "", password = "") {
  if (!bridge || state.busy) return false;
  set({ busy: true, error: "" });
  try {
    const data = await bridge.TeamLogin(url, user, password);
    apply(
      url ? JSON.parse(data) : { items: [], rooms: [], user: "" },
      shared(),
      url,
    );
    return true;
  } catch (e) {
    set({ error: String(e) });
    return false;
  } finally {
    set({ busy: false });
  }
}
async function run(action = "sync", id = "", member = "", extra: Item[] = []) {
  if (!bridge || state.busy || !state.url) return false;
  set({ busy: true, error: "" });
  try {
    const snapshot = shared();
    const writable = get().member.allowed.team;
    if (writable === undefined || (!writable && action !== "sync"))
      return false;
    const items = !writable
      ? []
      : [...snapshot.filter((r) => sent.get(r.id) !== r.rev), ...extra];
    const raw = await bridge.TeamSync(
      JSON.stringify({ items, action, id, member }),
    );
    apply(JSON.parse(raw), snapshot, state.url);
    return true;
  } catch (e) {
    set({ error: String(e) });
    return false;
  } finally {
    set({ busy: false });
  }
}
export async function startTeam() {
  if (started || !bridge) return;
  started = true;
  set({ busy: true });
  try {
    const [url, user] = await bridge.TeamAccount();
    set({ url, user });
    if (user) localStorage.setItem("bear-team-user", user);
  } catch (e) {
    set({ error: String(e) });
  } finally {
    set({ busy: false });
  }
  let previous = get().items;
  let access = get().member.allowed.team;
  subscribe(() => {
    if (access !== get().member.allowed.team) {
      access = get().member.allowed.team;
      if (access !== undefined) schedule();
    }
    if (!access) return;
    if (!state.url || get().items === previous) return;
    previous = get().items;
    if (shared().some((r) => sent.get(r.id) !== r.rev)) schedule();
  });
  const refresh = () => void run();
  window.addEventListener("online", refresh);
  window.addEventListener("focus", refresh);
  const poll = async () => {
    if (navigator.onLine && (!document.hidden || state.rooms.length))
      await run();
    window.setTimeout(
      poll,
      (state.rooms.length ? 30000 : 90000) * (0.9 + Math.random() * 0.2),
    );
  };
  window.setTimeout(poll, 27000 + Math.random() * 6000);
  refresh();
}

function Events({ events }: { events: Item["history"] }) {
  return (
    <div className="team-events">
      {events?.length ? (
        [...events]
          .sort((a, b) => b.at - a.at)
          .map((e, i) => (
            <div key={i}>
              <small>
                {new Date(e.at).toLocaleString("zh-CN", { hour12: false })} ·{" "}
                {e.author}
              </small>
              <p>{e.text}</p>
            </div>
          ))
      ) : (
        <small>暂无动态</small>
      )}
    </div>
  );
}

export function TeamFields({ r }: { r: Item }) {
  const s = useTeam();
  const room = s.rooms.find((x) => x.id === r.list);
  const [draft, setDraft] = useState({ id: r.id, text: "" });
  const value = draft.id === r.id ? draft.text : "";
  const team = isTeam(r);
  const author = team ? s.user : get().user || "本机";
  return (
    <section className="team-fields">
      <label className="team-line">
        <UserRoundCheck size={16} />
        负责人
        {team ? (
          <select
            aria-label="指派给成员"
            disabled={!!r.trash || !room || !get().member.allowed.team}
            value={r.assignee || ""}
            onChange={(e) => edit(r.id, { assignee: e.target.value })}
          >
            <option value="">未指派</option>
            {(room?.members || (r.assignee ? [r.assignee] : [])).map((u) => (
              <option key={u}>{u}</option>
            ))}
          </select>
        ) : (
          <input
            disabled={r.trash}
            aria-label="负责人"
            placeholder="填写姓名"
            value={r.assignee || ""}
            maxLength={60}
            onChange={(e) => edit(r.id, { assignee: e.target.value })}
          />
        )}
      </label>
      <div className="team-line">
        <MessageSquare size={16} />
        评论 · {r.comments?.length || 0}
      </div>
      {r.comments?.map((c) => (
        <div className="team-comment" key={c.id}>
          <small>
            {c.author} ·{" "}
            {new Date(c.at).toLocaleString("zh-CN", { hour12: false })}
          </small>
          <p>{c.text}</p>
        </div>
      ))}
      {!r.trash && (!team || get().member.allowed.team) && (
        <form
          className="team-line"
          onSubmit={(e) => {
            e.preventDefault();
            if (!value.trim() || !author) return;
            edit(r.id, {
              comments: [
                ...(r.comments || []),
                { author, id: uid(), text: value.trim(), at: Date.now() },
              ],
            });
            setDraft({ id: r.id, text: "" });
          }}
        >
          <input
            aria-label="添加评论"
            placeholder="写评论，回车发送"
            value={value}
            maxLength={4000}
            onChange={(e) => setDraft({ id: r.id, text: e.target.value })}
          />
          <button
            type="submit"
            className="icon blue"
            title="发送评论"
            disabled={!value.trim() || !author}
          >
            <Send size={16} />
          </button>
        </form>
      )}
      {team && s.error && <small className="danger">{s.error}</small>}
      <details>
        <summary>任务动态 · {r.history?.length || 0}</summary>
        <Events events={r.history} />
      </details>
    </section>
  );
}

export function TeamHistory({
  lists,
  open,
}: {
  lists: Item[];
  open: (id: string) => void;
}) {
  const s = useTeam();
  const sharedLists = lists.filter(isTeam);
  if (!sharedLists.length) return null;
  return (
    <div className="team-page">
      <section>
        <h3>已有协作清单 · 只读</h3>
        {sharedLists.map((list) => (
          <div key={list.id}>
            <strong>{list.title}</strong>
            {get()
              .items.filter(
                (r) => r.kind === "task" && r.list === list.id && !r.deleted,
              )
              .map((r) => (
                <button key={r.id} onClick={() => open(r.id)}>
                  {r.title}
                </button>
              ))}
            <Events
              events={s.rooms.find((room) => room.id === list.id)?.activity}
            />
          </div>
        ))}
      </section>
    </div>
  );
}
export function Team({
  lists,
  open,
}: {
  lists: Item[];
  open: (id: string) => void;
}) {
  const s = useTeam();
  const { items, member: membership } = useSyncExternalStore(subscribe, get);
  const [source, setSource] = useState(""),
    [title, setTitle] = useState(""),
    [member, setMember] = useState(""),
    [selected, select] = useState("");
  const room = s.rooms.find((r) => r.id === selected) || s.rooms[0];
  const mine = room?.owner === s.user;
  const sourceList = lists.find((r) => r.id === source && !isTeam(r));
  const tasks = sourceList
    ? items.filter(
        (r) =>
          r.kind === "task" &&
          r.list === source &&
          !r.deleted &&
          !r.trash &&
          !r.demo &&
          !isTeam(r),
      )
    : [];
  const assigned = items.filter(
    (r) =>
      r.kind === "task" &&
      !r.deleted &&
      !r.trash &&
      !r.done &&
      isTeam(r) &&
      r.assignee === s.user,
  );
  async function create() {
    if (!membership.allowed.team || !title.trim()) return;
    const id = "team:" + uid();
    const ids = new Map(tasks.map((r) => [r.id, id + ":" + uid()]));
    const copies = tasks.map((r) => ({
      ...r,
      id: ids.get(r.id)!,
      parent: ids.get(r.parent || ""),
      rev: uid(),
      list: id,
      updated: Date.now(),
      comments: undefined,
      history: undefined,
      assignee: undefined,
      source: undefined,
    }));
    if (
      await run("create", id, "", [
        make("list", title.trim(), {
          id,
          color: sourceList?.color || "#24b38c",
        }),
        ...copies,
      ])
    ) {
      select(id);
      setTitle("");
      setSource("");
    }
  }
  return (
    <div className="team-page">
      {s.error && (
        <p role="alert" className="danger">
          {s.error}
        </p>
      )}
      {!s.url ? (
        <section>
          <h3>
            <Users />
            连接协作服务
          </h3>
          <p>
            使用当前账号连接协作清单。只有加入同一清单的成员可以共同编辑任务、指派负责人和发表评论。
          </p>
          {get().user && (
            <button
              disabled={s.busy}
              onClick={() =>
                void login(
                  get().url.replace(/bearlist[.]json$/, "team.json"),
                  get().user,
                )
              }
            >
              使用当前登录账号
            </button>
          )}
          {!bridge && <p>请在桌面应用中连接协作服务。</p>}
        </section>
      ) : (
        <>
          <div className="team-line">
            <Users className="blue" />
            <strong>{s.user}</strong>
            <small>
              {s.busy
                ? "正在同步…"
                : s.last
                  ? "上次同步 " + s.last
                  : "等待同步"}
            </small>
            <span className="grow" />
            <button disabled={s.busy} onClick={() => void run()}>
              <RefreshCw size={15} />
              同步
            </button>
            <button
              disabled={s.busy}
              onClick={() => {
                if (
                  confirm(
                    "断开后将清除本机的协作副本，未同步的修改会丢失。继续吗？",
                  )
                )
                  void login("");
              }}
            >
              断开
            </button>
          </div>

          <section>
            <h3>
              <Plus />
              新建协作清单{membership.vipOnly.team ? " · VIP" : ""}
            </h3>
            {!membership.allowed.team ? (
              <p>
                {get().memberError ||
                  "新建清单需要 VIP，仍可查询已有清单。请在设置里开通会员。"}
              </p>
            ) : (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void create();
                }}
              >
                <div className="team-line">
                  <select
                    value={source}
                    aria-label="选择复制来源"
                    onChange={(e) => {
                      const id = e.target.value;
                      setSource(id);
                      setTitle(
                        id
                          ? (lists.find((l) => l.id === id)?.title || "") +
                              " · 协作"
                          : "",
                      );
                    }}
                  >
                    <option value="">从空白开始</option>
                    {lists
                      .filter((l) => !isTeam(l))
                      .map((l) => (
                        <option key={l.id} value={l.id}>
                          复制「{l.title}」
                        </option>
                      ))}
                  </select>
                  <input
                    placeholder="协作清单名称"
                    aria-label="协作清单名称"
                    value={title}
                    maxLength={60}
                    onChange={(e) => setTitle(e.target.value)}
                  />
                  <button
                    className="primary"
                    disabled={s.busy || !title.trim()}
                  >
                    创建
                  </button>
                </div>
                <p>
                  {sourceList
                    ? "将上传 " +
                      tasks.length +
                      " 项任务和笔记，含附件和已完成内容。示例、回收站、指派、评论及动态不复制。个人原件和协作副本独立更新。"
                    : "创建后可在侧栏打开协作清单，直接添加任务或笔记。"}
                </p>
              </form>
            )}
          </section>
          {room && (
            <section>
              <div className="team-line">
                <h3>
                  <Users />
                  清单成员 · {room.members.length}
                </h3>
                <select
                  aria-label="选择协作清单"
                  value={room.id}
                  onChange={(e) => {
                    select(e.target.value);
                    setMember("");
                  }}
                >
                  {s.rooms.map((v) => (
                    <option value={v.id} key={v.id}>
                      {lists.find((l) => l.id === v.id)?.title || v.id}
                    </option>
                  ))}
                </select>
              </div>
              <p>
                所有成员可编辑任务、查看附件与评论。仅所有者可管理成员和解散清单。
              </p>
              <div className="team-line">
                {room.members.map((u) => (
                  <span className="team-user" key={u}>
                    {u}
                    {u === room.owner ? " · 所有者" : ""}
                    {mine && u !== room.owner && (
                      <button
                        title={"移除 " + u}
                        disabled={s.busy}
                        onClick={() => {
                          if (confirm("确定撤销 " + u + " 的访问权限？"))
                            void run("remove", room.id, u);
                        }}
                      >
                        <X size={14} />
                      </button>
                    )}
                  </span>
                ))}
              </div>
              {mine && (
                <form
                  className="team-line"
                  onSubmit={async (e) => {
                    e.preventDefault();
                    if (await run("add", room.id, member.trim())) setMember("");
                  }}
                >
                  <input
                    aria-label="新成员账号"
                    placeholder="输入已有协作账号"
                    value={member}
                    onChange={(e) => setMember(e.target.value)}
                  />
                  <button
                    className="primary"
                    disabled={!member.trim() || s.busy}
                  >
                    <UserPlus size={16} />
                    添加成员
                  </button>
                </form>
              )}
              <button
                className="danger"
                disabled={s.busy}
                onClick={() => {
                  if (
                    confirm(
                      mine
                        ? "解散将永久删除服务器上的本清单及其任务，所有成员均失去访问权限。确定解散？"
                        : "退出后将失去本清单的访问权限。确定退出？",
                    )
                  )
                    void run(mine ? "delete" : "leave", room.id);
                }}
              >
                {mine ? "解散清单" : "退出清单"}
              </button>
            </section>
          )}
          {assigned.length > 0 && (
            <section>
              <h3>
                <UserRoundCheck />
                指派给我 · {assigned.length}
              </h3>
              {assigned.map((r) => (
                <button
                  key={r.id}
                  className="team-task"
                  onClick={() => open(r.id)}
                >
                  {r.title}
                  <small>{lists.find((l) => l.id === r.list)?.title}</small>
                </button>
              ))}
            </section>
          )}
          {room && (
            <section>
              <h3>
                <History />
                清单动态
              </h3>
              <Events events={room.activity} />
            </section>
          )}
        </>
      )}
    </div>
  );
}
