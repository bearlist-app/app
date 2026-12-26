import { refreshMember } from "./extensionStore";
import "./membership.css";
import { useState, useEffect, useSyncExternalStore } from "react";
import { ChevronDown, Crown, RefreshCw } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { subscribe, get, requestAccount } from "./store";
import { mobile } from "../mobile/mobile";

export function openPlatform(link: string) {
  const url = new URL(link);
  if (
    url.protocol !== "https:" ||
    ![
      "wx.tenpay.com",
      "openapi.alipay.com",
      "openauth.alipay.com",
      "open.weixin.qq.com",
      "open.douyin.com",
    ].includes(url.hostname)
  )
    throw Error("平台地址无效");
  if (mobile) location.assign(url.href);
  else (window as any).runtime.BrowserOpenURL(url.href);
}
const amount = (v: number) => "¥" + (v / 100).toFixed(2);
const channelName = (v: string) => (v === "wechat" ? "微信支付" : "支付宝");
export function Membership({
  expanded = false,
  account,
}: {
  expanded?: boolean;
  account?: string;
}) {
  const { member: m, memberError } = useSyncExternalStore(subscribe, get);
  const [visible, show] = useState(expanded),
    [days, choose] = useState(0),
    [busy, wait] = useState(false),
    [error, fail] = useState("");
  const [pending, set] = useState<{ id: string; url: string }>();
  const duration = m.prices[days] ? days : Number(Object.keys(m.prices)[0]);
  const paid = pending && m.orders.some((o) => o.ID === pending.id);
  useEffect(() => {
    if (!pending || paid) return;
    const t = setInterval(refreshMember, 3500);
    const end = setTimeout(() => {
      clearInterval(t);
      set(undefined);
      fail("支付等待已结束，请刷新确认付款记录。");
    }, 900000);
    return () => {
      clearInterval(t);
      clearTimeout(end);
    };
  }, [pending, paid]);
  async function pay(channel: string) {
    wait(true);
    fail("");
    try {
      const order = await requestAccount("", "member/order", {
        days: duration,
        cents: m.prices[duration],
        revision: m.revision,
        channel,
        mobile,
      });
      if (!order.url.startsWith("weixin://wxpay/")) openPlatform(order.url);
      set(order);
    } catch (e) {
      fail(String(e));
      void refreshMember();
    } finally {
      wait(false);
    }
  }
  return (
    <section className={"membership" + (expanded ? " featured" : "")}>
      <header>
        {account && (
          <>
            <img src="/bear-192.png" alt="" width={46} height={46} />
            <b className="memberName">{account}</b>
          </>
        )}
        <div className="memberIdentity">
          <strong
            className={
              account
                ? m.vip && !memberError
                  ? "memberStatus isVip"
                  : "memberStatus"
                : undefined
            }
          >
            <Crown size={account ? 15 : 20} />{" "}
            {memberError
              ? "会员状态待确认"
              : m.vip
                ? "小熊 VIP"
                : m.until
                  ? "VIP 已到期"
                  : "普通账号"}
          </strong>
          <button
            aria-label="刷新会员状态"
            onClick={() => void refreshMember()}
          >
            <RefreshCw size={16} />
          </button>
        </div>
        {!expanded && (
          <button type="button" className="upgrade" aria-expanded={visible} onClick={() => show(!visible)}>
            <span>{visible ? "收起" : m.vip ? "续费会员" : "升级会员"}</span>
            {mobile && account && <ChevronDown size={15} aria-hidden="true" />}
          </button>
        )}
      </header>
      {m.until > 0 && (
        <small
          title={new Date(m.until).toLocaleString("zh-CN", { hour12: false })}
        >
          {mobile && account ? "有效期至 " : "会员有效期至 "}
          {mobile && account
            ? new Date(m.until).toLocaleDateString("zh-CN")
            : new Date(m.until).toLocaleString("zh-CN", { hour12: false })}
        </small>
      )}
      {visible && (
        <>
          <p>
            {Object.entries({
              timeline: "时间线",
              stats: "数据统计",
              team: "共享协作",
              assistant: "AI 助手",
              integrations: "第三方关联",
            })
              .filter(([k]) => m.vipOnly[k])
              .map(([, t]) => t)
              .join("、") || "当前功能已全部开放"}
            。到期后仍可查询原有数据。
          </p>
          {pending ? (
            <div className="checkout">
              {paid ? (
                <strong>支付成功，会员已生效</strong>
              ) : (
                <>
                  {pending.url.startsWith("weixin:") ? (
                    <>
                      <QRCodeSVG
                        value={pending.url}
                        size={160}
                        marginSize={4}
                      />
                      <b>微信扫码支付</b>
                    </>
                  ) : (
                    <button onClick={() => openPlatform(pending.url)}>
                      重新打开收银台
                    </button>
                  )}
                  <small>等待支付结果，付款后将自动开通</small>
                </>
              )}
              <button
                onClick={() => {
                  set(undefined);
                  void refreshMember();
                }}
              >
                {paid ? "完成" : "返回"}
              </button>
            </div>
          ) : m.channels.length ? (
            <>
              <div className="plans">
                {Object.entries(m.prices).map(([d, v]) => (
                  <button
                    key={d}
                    disabled={busy}
                    aria-pressed={duration === +d}
                    onClick={() => choose(+d)}
                  >
                    <span>
                      {m.names[d] || d + " 天"}
                      {m.names[d] && <small>{d} 天</small>}
                    </span>{" "}
                    <strong>{amount(v)}</strong>
                  </button>
                ))}
              </div>
              <div className="plans">
                {m.channels.map((ch) => (
                  <button
                    className={ch}
                    disabled={busy}
                    key={ch}
                    onClick={() => void pay(ch)}
                  >
                    {channelName(ch)} {amount(m.prices[duration])}
                  </button>
                ))}
              </div>
              <small>一次性付款，不自动扣费。续费从当前到期时间顺延。</small>
            </>
          ) : (
            <small>
              {memberError || "当前服务暂未开放在线支付，可联系管理员开通。"}
            </small>
          )}
          {error && <p role="alert">{error}</p>}
          {m.orders.length > 0 && (
            <details>
              <summary>付款记录 · {m.orders.length}</summary>
              {m.orders.map((o) => (
                <p key={o.ID}>
                  {new Date(o.Paid).toLocaleDateString("zh-CN")} ·{" "}
                  {channelName(o.Channel)} · {o.Days} 天 · {amount(o.Cents)}
                  <br />
                  <small>{o.ID}</small>
                </p>
              ))}
            </details>
          )}
        </>
      )}
    </section>
  );
}
