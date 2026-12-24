import { useEffect, useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import {
  Check,
  Copy,
  Link2,
  Share2,
  QrCode,
  ShieldCheck,
  Users,
  Clock3,
} from "lucide-react";
import { get, logout } from "./store";
import { inviteRequest, refreshTeam, useTeam } from "./Team";
import {
  inviteCode,
  rememberInvite,
  type Invitation,
  type InviteRequest,
} from "./inviteLink";
import "./invitations.css";

const errorText = (e: unknown) => String(e).replace(/^Error: /, "");
const origin = () => new URL(get().url).origin;
const expiry = (i: Invitation) =>
  new Date(i.expires).toLocaleString("zh-CN", { hour12: false });
function useAction() {
  const [busy, setBusy] = useState(false),
    [error, fail] = useState("");
  function act(fn: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    fail("");
    void fn()
      .catch((e) => fail(errorText(e)))
      .finally(() => setBusy(false));
  }
  return { busy, error, act };
}

export function InviteOwner({ id }: { id: string }) {
  const team = useTeam();
  const current = team.invites.find((i) => i.id === id);
  const [approval, review] = useState(false),
    [days, valid] = useState(7),
    [qr, showQR] = useState(false),
    [message, note] = useState("");
  const { busy, error, act } = useAction();
  const title = get().items.find((item) => item.id === id)?.title;
  const link = current ? origin() + "/join#" + current.code : "";
  const text = current
    ? "邀请你加入小熊日程「" +
      title +
      "」\n" +
      link +
      "\n邀请码 " +
      current.code +
      " · " +
      (current.approval ? "需审批" : "确认即可加入") +
      " · " +
      expiry(current) +
      " 前有效"
    : "";
  function send(params: InviteRequest) {
    act(async () => {
      note("");
      await inviteRequest({ ...params, id, code: current?.code });
      if (params.action === "revoke") showQR(false);
      if (params.action === "approve" || params.action === "reject")
        await refreshTeam();
    });
  }
  async function copy(value: string) {
    try {
      await navigator.clipboard.writeText(value);
      note(value === text ? "已复制邀请，粘贴到微信即可发送" : "已复制邀请码");
    } catch {
      note("请长按或选中下方的邀请内容复制");
      showQR(true);
    }
  }
  async function share() {
    if (navigator.share) {
      try {
        await navigator.share({ text, title: "小熊日程 · 清单邀请" });
      } catch (e) {
        if ((e as Error).name !== "AbortError") await copy(text);
      }
    } else if (
      /BearListNative|BearListAndroid/.test(navigator.userAgent) &&
      current
    ) {
      location.href = "bearlist-share://invite/" + current.code;
    } else await copy(text);
  }
  return (
    <div className="invitePanel">
      <h2>邀请成员</h2>
      <h3>
        <Users size={18} />
        {title}
      </h3>
      <p>新成员可编辑任务、查看附件和评论。仅所有者可管理成员。</p>
      {!current ? (
        <>
          <label className="invLine">
            加入需审批
            <input
              type="checkbox"
              checked={approval}
              onChange={(e) => review(e.target.checked)}
            />
          </label>
          <p>
            {approval
              ? "你同意后，对方才能查看清单。"
              : "链接被转发后，其他人也能加入。请只发给信任的人。"}
          </p>
          <label className="invLine">
            有效期
            <select
              value={days}
              onChange={(e) => valid(Number(e.target.value))}
            >
              <option value="1">24 小时</option>
              <option value="7">7 天</option>
              <option value="30">30 天</option>
            </select>
          </label>
          <button
            className="primary"
            disabled={busy || !get().member.allowed.team}
            onClick={() => send({ action: "invite", days, approval })}
          >
            生成邀请
          </button>
          {!get().member.allowed.team && <p>当前账号没有生成邀请权限。</p>}
        </>
      ) : (
        <>
          <div className="invInfo">
            <ShieldCheck size={17} />
            {current.approval ? "加入需审批" : "确认即可加入"} ·{" "}
            {expiry(current)} 到期
          </div>
          {!current.approval && <p>获得链接的人都能加入，请谨慎转发。</p>}
          <div className="invLine">
            <b data-testid="invite-code">{current.code}</b>
            <button onClick={() => act(() => copy(current.code))}>
              <Copy />
              复制码
            </button>
          </div>
          <div className="invActions">
            <button onClick={() => act(share)}>
              <Share2 />
              分享
            </button>
            <button onClick={() => act(() => copy(text))}>
              <Link2 />
              复制邀请
            </button>
            <button onClick={() => showQR(!qr)}>
              <QrCode />
              二维码
            </button>
          </div>
          {message && <p role="status">{message}</p>}
          {qr && (
            <>
              <QRCodeSVG
                className="inviteQR"
                size={204}
                marginSize={3}
                value={link}
                title="清单邀请二维码"
              />
              <p>用小熊日程「扫一扫」加入</p>
              <textarea
                readOnly
                aria-label="邀请内容"
                value={text}
                onFocus={(e) => e.target.select()}
              />
            </>
          )}
          {current.applicants?.map((user) => (
            <div key={user} className="invLine">
              <span>{user} 申请加入</span>
              <button
                disabled={busy}
                onClick={() => send({ action: "reject", member: user })}
              >
                拒绝
              </button>
              <button
                disabled={busy || !get().member.allowed.team}
                onClick={() => send({ action: "approve", member: user })}
              >
                同意加入
              </button>
            </div>
          ))}
          <button
            className="danger"
            disabled={busy}
            onClick={() => {
              if (
                confirm(
                  "停用后原链接、二维码和邀请码失效，未处理的申请会关闭。已加入的成员不受影响。",
                )
              )
                send({ action: "revoke" });
            }}
          >
            停用邀请
          </button>
        </>
      )}
      {error && (
        <p role="alert" className="danger">
          {error}
        </p>
      )}
    </div>
  );
}

export function JoinList({
  initial,
  open,
  close,
}: {
  initial: string;
  open: (id: string) => void;
  close: () => void;
}) {
  const [input, type] = useState(initial),
    [info, display] = useState<Invitation>();
  const { busy, error, act } = useAction();
  const [pollError, report] = useState("");
  const team = useTeam();
  const pending = info?.status === "pending";
  async function handle(invite: Invitation | undefined) {
    if (!invite) return;
    display(invite);
    if (invite.status === "joined" || invite.status === "owner") {
      await refreshTeam();
      if (get().items.some((r) => r.id === invite.id)) open(invite.id);
      else throw Error("无法打开清单，请重新查看邀请");
    }
  }
  function preview() {
    act(async () => {
      report("");
      const code = inviteCode(input, origin());
      if (!code) throw Error("请填写 8 位邀请码或当前服务的完整邀请链接");
      await handle(await inviteRequest({ action: "preview", code }));
    });
  }
  useEffect(() => {
    if (initial) preview();
  }, [initial]);
  useEffect(() => {
    if (!pending || !info) return;
    let done = false;
    const poll = async () => {
      if (done || document.hidden || !navigator.onLine) return;
      try {
        const result = await inviteRequest({
          action: "preview",
          code: info.code,
        });
        if (!done) {
          report("");
          await handle(result);
        }
      } catch (e) {
        if (!done) report(errorText(e));
      }
    };
    const t = setInterval(poll, 8000);
    window.addEventListener("focus", poll);
    return () => {
      done = true;
      clearInterval(t);
      window.removeEventListener("focus", poll);
    };
  }, [pending, info?.code]);
  useEffect(() => {
    if (pending && info && team.rooms.some((r) => r.id === info.id))
      open(info.id);
  }, [team.rooms, pending]);
  return (
    <div className="invitePanel">
      <h2>加入清单</h2>
      {pending && pollError && (
        <p className="danger" role="alert">
          {pollError}
        </p>
      )}
      {!info ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            preview();
          }}
        >
          <p>粘贴邀请消息、链接或输入 8 位邀请码，查看清单信息后再确认。</p>
          <input
            aria-label="邀请码或邀请链接"
            autoFocus={!initial}
            value={input}
            onChange={(e) => type(e.target.value)}
            onPaste={(e) => {
              // Read the original message before a single-line input removes line breaks.
              const code = inviteCode(
                e.clipboardData.getData("text/plain"),
                origin(),
              );
              if (!code) return;
              e.preventDefault();
              type(code);
            }}
            placeholder="邀请码或邀请链接"
            maxLength={512}
          />
          <button
            type="submit"
            className="primary"
            disabled={busy || !input.trim()}
          >
            {busy ? "正在查看…" : "查看邀请"}
          </button>
        </form>
      ) : (
        <>
          <p>{info.owner} 邀请你加入</p>
          <h3>
            <Users />
            {info.title}
          </h3>
          <div className="invInfo">
            <Clock3 size={16} />
            {info.approval ? "加入需审批" : "确认即可加入"} · {expiry(info)}{" "}
            到期
          </div>
          {pending ? (
            <>
              <p role="status">等待所有者审批，通过后会同步到你的清单。</p>
              <button className="primary" onClick={close}>
                完成
              </button>
              <button
                disabled={busy}
                onClick={() =>
                  act(async () =>
                    handle(
                      await inviteRequest({
                        action: "withdraw",
                        code: info.code,
                      }),
                    ),
                  )
                }
              >
                撤回申请
              </button>
            </>
          ) : info.status === "rejected" ? (
            <p>申请未通过，请联系清单所有者。</p>
          ) : info.status === "joined" || info.status === "owner" ? (
            <button className="primary" disabled={busy} onClick={preview}>
              打开清单
            </button>
          ) : (
            <>
              <p>
                加入后可查看并编辑这份清单的任务、查看附件和评论。个人清单保持私密。
              </p>
              <div className="invLine">
                使用账号 {get().user}
                <button
                  disabled={busy}
                  onClick={() =>
                    act(async () => {
                      if (confirm("退出当前账号，并在重新登录后继续加入？")) {
                        rememberInvite(info.code);
                        await logout();
                      }
                    })
                  }
                >
                  切换账号
                </button>
              </div>
              <button
                className="primary"
                disabled={busy}
                onClick={() =>
                  act(async () =>
                    handle(
                      await inviteRequest({ action: "join", code: info.code }),
                    ),
                  )
                }
              >
                <Check />
                {info.approval ? "申请加入" : "确认加入"}
              </button>
              <button onClick={close}>暂不加入</button>
            </>
          )}
        </>
      )}
      {error && (
        <p role="alert" className="danger">
          {error}
        </p>
      )}
    </div>
  );
}
