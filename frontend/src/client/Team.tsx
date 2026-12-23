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
import {
  api,
  get,
  edit,
  save,
  subscribe,
  canEditTeam,
  set as updateStore,
} from "./store";
import { mobile, phoneStore } from "../mobile/mobile";
import type { Invitation, InviteRequest } from "./inviteLink";
import { isTeam } from "./rules";
import "./team.css";

type Room = {
  id: string;
  owner: string;
  members: string[];
  activity: NonNullable<Item["history"]>;
};
type Response = {
  invites?: Invitation[];
  editable?: string[];
  rooms: Room[];
  user: string;
  items: Item[];
};
type Bridge = {
  TeamAccount(): Promise<string[]>;
  TeamLogin(url: string, user: string, password: string): Promise<string>;
  TeamSync(raw: string): Promise<string>;
};
const address = () => get().url.replace(/bearlist[.]json$/, "team.json");
const disconnectKey = () => "bear-team-off:" + get().user;
const bridge: Bridge | undefined = mobile
  ? {
      TeamAccount: async () =>
        localStorage.getItem(disconnectKey())
          ? ["", ""]
          : [address(), get().user],
      TeamLogin: async (url) => {
        if (!url) return "";
        const result = await phoneStore.TeamSync(
          JSON.stringify({ action: "syncInvites", items: [] }),
        );
        return result;
      },
      TeamSync: (body) => phoneStore.TeamSync(body),
    }
  : (api as unknown as Bridge | undefined);
const empty = {
  url: "",
  user: "",
  invites: [] as Invitation[],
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
export function useTeam() {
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
  const editable =
    response.editable ??
    get().teamEdits.filter((id) => rooms.some((r) => r.id === id));
  updateStore({ teamEdits: editable });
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
      (before.get(r.id) !== r.rev || r.updated > (received?.updated ?? 0)) &&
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
  if (
    pending &&
    shared().some((r) => canEditTeam(r) && sent.get(r.id) !== r.rev)
  )
    schedule();
  if (user) localStorage.setItem("bear-team-user", user);
  else localStorage.removeItem("bear-team-user");
  set({
    invites: !user
      ? []
      : (response.invites ?? state.invites.filter((i) => allowed.has(i.id))),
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
    if (url) localStorage.removeItem(disconnectKey());
    else localStorage.setItem(disconnectKey(), "1");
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
    const refresh = action === "sync";
    if (!writable && !refresh && action !== "leave") return false;
    const items =
      !refresh && !writable
        ? []
        : [
            ...snapshot.filter(
              (r) => canEditTeam(r) && sent.get(r.id) !== r.rev,
            ),
            ...extra,
          ];
    const request = (op: string) =>
      bridge!.TeamSync(JSON.stringify({ items, action: op, id, member }));
    let raw;
    try {
      raw = await request(refresh ? "syncInvites" : action);
    } catch (error) {
      if (!refresh || !String(error).includes("无效的协作操作")) throw error;
      raw = await request("sync");
    }
    const result: Response = JSON.parse(raw);
    if (refresh) {
      result.invites ??= [];
      result.editable ??= [];
      if (state.last)
        for (const room of result.rooms) {
          const prior = state.rooms.find((r) => r.id === room.id);
          if (!prior) {
            if (
              state.invites.some(
                (i) => i.id === room.id && i.status === "pending",
              )
            )
              window.dispatchEvent(
                new CustomEvent("bear-error", {
                  detail:
                    "加入申请已通过 · " +
                    (result.items.find((item) => item.id === room.id)?.title ||
                      "协作清单"),
                }),
              );
            continue;
          }
          const added = room.members.filter(
            (user) => !prior.members.includes(user),
          );
          if (added.length)
            window.dispatchEvent(
              new CustomEvent("bear-error", {
                detail:
                  added.join("、") +
                  " 已加入「" +
                  (result.items.find((item) => item.id === room.id)?.title ||
                    "协作清单") +
                  "」",
              }),
            );
        }
      for (const invite of result.invites || []) {
        const prior = state.invites.find((i) => i.code === invite.code);
        if (invite.applicants?.some((u) => !prior?.applicants?.includes(u)))
          window.dispatchEvent(
            new CustomEvent("bear-error", {
              detail: "「" + invite.title + "」有新的加入申请",
            }),
          );
      }
    }
    apply(result, snapshot, state.url);
    return true;
  } catch (e) {
    set({ error: String(e) });
    return false;
  } finally {
    set({ busy: false });
  }
}
async function idle() {
  if (!state.busy) return;
  await new Promise<void>((resolve) => {
    const off = listen(() => {
      if (!state.busy) {
        off();
        resolve();
      }
    });
  });
}
export async function refreshTeam() {
  await idle();
  if (!(await run())) throw Error(state.error || "同步未完成，请重试");
}
export async function inviteRequest(request: InviteRequest) {
  await idle();
  if (!bridge || !get().user) throw Error("请先登录");
  if (!state.url && !(await login(address(), get().user)))
    throw Error(state.error || "协作连接失败");
  if (state.user !== get().user || state.url !== address())
    throw Error("请先切换至当前账号的协作服务");
  await idle();
  set({ busy: true });
  try {
    const raw = await bridge.TeamSync(
      JSON.stringify({ ...request, items: [] }),
    );
    const response: Response = JSON.parse(raw);
    const invite = response.invites?.[0];
    if (request.action === "revoke" || invite) {
      const visible =
        invite && ["owner", "pending", "rejected"].includes(invite.status);
      set({
        invites: [
          ...state.invites.filter((i) => i.id !== (invite?.id || request.id)),
          ...(visible ? [invite] : []),
        ],
      });
    }
    if (!invite && request.action !== "revoke")
      throw Error("请更新协作服务后重试");
    return invite;
  } finally {
    set({ busy: false });
  }
}
export async function startTeam() {
  if (started || !bridge?.TeamAccount || !get().user) return;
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
    if (!access && !get().teamEdits.length) return;
    if (!state.url || get().items === previous) return;
    previous = get().items;
    if (shared().some((r) => canEditTeam(r) && sent.get(r.id) !== r.rev))
      schedule();
  });
  const refresh = () => void run();
  if (
    !state.url &&
    !mobile &&
    get().user &&
    !localStorage.getItem(disconnectKey())
  ) {
    await login(address(), get().user);
  }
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
            disabled={!!r.trash || !room || !canEditTeam(r)}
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
      {!r.trash && (!team || canEditTeam(r)) && (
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

export function Team({
  invite,
  lists,
  open,
}: {
  lists: Item[];
  invite: (id: string) => void;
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
          {!bridge && <p>请先登录协作服务。</p>}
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
                  "新建清单需要 VIP。可免费加入并编辑受邀清单。"}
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
                {mine && (
                  <button onClick={() => invite(room.id)}>
                    <UserPlus size={16} />
                    邀请成员
                  </button>
                )}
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
                受邀成员可编辑任务、查看附件与评论。仅所有者可管理成员和解散清单。
              </p>
              <div className="team-line">
                {room.members.map((u) => (
                  <span className="team-user" key={u}>
                    {u}
                    {u === room.owner ? " · 所有者" : ""}
                    {mine && membership.allowed.team && u !== room.owner && (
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
              {mine && membership.allowed.team && (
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
