import { useState, useEffect, useRef } from "react";
import {
  ArrowRight,
  QrCode,
  Smartphone,
  ScanLine,
  MessageCircle,
  Music2,
  Wallet,
  Eye,
  EyeOff,
  LockKeyhole,
  UserRound,
} from "lucide-react";
import { QRCodeSVG } from "qrcode.react";

import { requestAccount, login } from "./store";
import { mobile } from "../mobile/mobile";
import "./login.css";

function openPlatform(link: string) {
  const url = new URL(link);
  if (
    url.protocol !== "https:" ||
    !["openauth.alipay.com", "open.weixin.qq.com", "open.douyin.com"].includes(
      url.hostname,
    )
  )
    throw Error("平台地址无效");
  if (mobile) location.assign(url.href);
  else (window as any).runtime.BrowserOpenURL(url.href);
}

function Scene() {
  return (
    <div className="loginScene" aria-hidden="true">
      <div>
        <strong>小熊清单</strong>
        <span>把今天的计划，一件件完成。</span>
      </div>
      <svg viewBox="0 0 400 350" fill="none">
        <defs>
          <linearGradient id="hill" x2="0" y2="1">
            <stop stopColor="#91acfc" />
            <stop offset="1" stopColor="#6284eb" />
          </linearGradient>
          <g id="pine">
            <path d="M0 0l-21 48h9l-19 38h62L12 48h9Z" fill="currentColor" />
            <path
              d="M0 48v53"
              stroke="#3959be"
              strokeWidth="4"
              strokeLinecap="round"
            />
          </g>
        </defs>
        <circle cx="291" cy="65" r="42" fill="#fff1cd" />
        <path
          d="M17 83h94q-5-14-23-12C83 43 44 40 39 67Q20 65 17 83m281 24h94q-3-12-21-12c-6-28-41-20-42 0q-23-4-31 12"
          fill="white"
          opacity=".82"
        />
        <path d="M0 166Q45 95 127 126T287 133T400 143V350H0Z" fill="#b4c9ff" />
        <path
          d="M0 159Q81 149 154 195T338 160L400 120V350H0Z"
          fill="url(#hill)"
        />
        <use href="#pine" x="38" y="139" color="#6484eb" />
        <use href="#pine" x="365" y="114" color="#6688e5" />
        <path d="M0 233Q145 182 400 237V350H0Z" fill="#587ae1" />
        <path d="M0 244Q162 318 400 202V350H0Z" fill="#4064d2" />
        <ellipse
          cx="201"
          cy="301"
          rx="123"
          ry="20"
          fill="#274cbb"
          opacity=".5"
        />
        <g stroke="#284783" strokeWidth="4" strokeLinejoin="round">
          <path
            d="M123 258q-8-99 76-99t82 99q2 45-82 45t-76-45"
            fill="#f6fbff"
          />
          <circle cx="129" cy="113" r="32" fill="#fff" />
          <circle cx="260" cy="113" r="32" fill="#fff" />
          <circle cx="129" cy="113" r="16" stroke="none" fill="#ffc8bc" />
          <circle cx="260" cy="113" r="16" stroke="none" fill="#ffc8bc" />
          <path
            d="M106 167c0-51 39-87 89-87s89 36 89 87c0 38-38 52-89 52s-89-14-89-52Z"
            fill="#fff"
          />
          <g fill="#233b71" stroke="none">
            <ellipse cx="161" cy="154" rx="6" ry="7" />
            <ellipse cx="229" cy="154" rx="6" ry="7" />
            <path d="M185 164q10-6 20 0 0 9-10 10t-10-10" />
          </g>
          <path
            d="M195 173v6m-12 0q6 9 12 0 6 9 12 0"
            strokeLinecap="round"
            strokeWidth="3"
          />
          <ellipse
            cx="142"
            cy="173"
            rx="11"
            ry="6"
            fill="#ffd4cb"
            stroke="none"
          />
          <ellipse
            cx="248"
            cy="173"
            rx="11"
            ry="6"
            fill="#ffd4cb"
            stroke="none"
          />
          <ellipse
            cx="128"
            cy="281"
            rx="29"
            ry="32"
            transform="rotate(-34 128 281)"
            fill="white"
          />
          <ellipse
            cx="265"
            cy="281"
            rx="29"
            ry="32"
            transform="rotate(34 265 281)"
            fill="white"
          />
          <g transform="rotate(8 208 246)">
            <rect
              x="163"
              y="202"
              width="88"
              height="99"
              rx="9"
              fill="#f8fbff"
            />
            <rect
              x="186"
              y="195"
              width="42"
              height="15"
              rx="5"
              fill="#ffcb66"
            />
            <path
              d="M178 233l5 5 10-12m-15 29 5 5 10-12"
              stroke="#30b990"
              strokeLinecap="round"
            />
            <path
              d="M204 233h30m-30 22h30m-56 21h53"
              stroke="#acc0ee"
              strokeLinecap="round"
            />
          </g>
          <ellipse
            cx="258"
            cy="232"
            rx="23"
            ry="18"
            fill="white"
            transform="rotate(-28 258 232)"
          />
          <path d="M99 191l4-17 15 9 37 67-16 8Z" fill="#ffca67" />
          <ellipse
            cx="141"
            cy="229"
            rx="27"
            ry="21"
            transform="rotate(35 141 229)"
            fill="white"
          />
        </g>
        <path
          d="M310 142v19m-9-10h18M78 120v16m-8-8h16M320 260v14m-7-7h14"
          stroke="#fff5c1"
          strokeWidth="4"
          strokeLinecap="round"
        />
      </svg>
    </div>
  );
}

const methods = { wechat: "微信", alipay: "支付宝", douyin: "抖音" };
type Options = Record<string, boolean>;
type Result = { user: string; password: string; enroll?: string };
const auth = (op: string, body: object = {}) =>
  requestAccount("", "auth/" + op, body);
const message = (e: unknown) => String(e).replace(/^Error: /, "");
export function Login({ ready }: { ready: () => Promise<void> }) {
  const [opt, options] = useState<Options>({});
  const [user, setUser] = useState<string>(
    JSON.parse(localStorage.getItem("bear-login") || "{}").user || "",
  );
  const [password, setPassword] = useState(""),
    [visible, reveal] = useState(false);
  const [signup, register] = useState(false),
    [enroll, guide] = useState(""),
    [bind, link] = useState(false);
  const [mode, method] = useState("password"),
    [phone, setPhone] = useState(""),
    [code, setCode] = useState(""),
    [secret, setSecret] = useState("");
  const [busy, wait] = useState(false),
    [error, fail] = useState(""),
    [cooldown, tick] = useState(0);
  const [qr, display] = useState<{
    url: string;
    secret: string;
    code: string;
  }>();
  const [approve, confirm] = useState("");
  const [pair] = useState(() =>
    mobile
      ? location.hash.match(/^#pair=([a-f0-9]{32})$/)?.[1] ||
        sessionStorage.getItem("bear-pair") ||
        ""
      : "",
  );
  const returning = useRef(false);
  const creating = signup && !bind;
  const social = Object.hasOwn(methods, mode);
  const providers = Object.entries(methods).filter(([k]) => opt[k]);
  function change(k: string) {
    fail("");
    setPassword("");
    reveal(false);
    method(k);
    setCode("");
    setSecret("");
    display(undefined);
  }
  function switchMode() {
    if (enroll) link(!bind);
    else register(!signup);
    change("password");
    setUser("");
  }
  async function action(fn: () => Promise<void>) {
    if (busy) return;
    wait(true);
    fail("");
    try {
      await fn();
    } catch (e) {
      fail(message(e));
    } finally {
      wait(false);
    }
  }
  async function signedIn(data: Result, original?: string) {
    if (data.enroll) {
      guide(data.enroll);
      register(true);
      link(!opt.signup);
      setUser("");
      change("password");
      return;
    }
    await login("", data.user, data.password, original);
    if (pair) {
      sessionStorage.removeItem("bear-pair");
      try {
        const response = await requestAccount("", "member/approve", { pair });
        confirm(response.code);
        return;
      } catch {
        window.alert("扫码请求已过期，已在本机登录。");
      }
    }
    await ready();
  }
  useEffect(() => {
    if (returning.current) return;
    returning.current = true;
    if (pair) {
      sessionStorage.setItem("bear-pair", pair);
      history.replaceState(null, "", "/app");
    }
    const callback = mobile && location.hash.match(/^#bear-code=(\d{6})$/);
    void auth("options")
      .then(async (data) => {
        options(data);
        if (callback) {
          history.replaceState(null, "", "/app");
          const pending = JSON.parse(
            sessionStorage.getItem("bear-oauth") || "null",
          );
          sessionStorage.removeItem("bear-oauth");
          if (!pending) {
            fail("授权请求已过期，请重试");
            return;
          }
          const result = await auth("finish", {
            ...pending,
            code: callback[1],
          });
          if (result.enroll) {
            guide(result.enroll);
            register(true);
            link(!data.signup);
            setUser("");
            change("password");
          } else await signedIn(result);
        }
      })
      .catch((e) => {
        if (callback) fail(message(e));
      });
  }, []);
  useEffect(() => {
    if (!cooldown) return;
    const timer = setTimeout(() => tick(cooldown - 1), 1000);
    return () => clearTimeout(timer);
  }, [cooldown]);
  useEffect(() => {
    if (!qr) return;
    let cancel = false,
      timer = 0;
    const poll = async () => {
      try {
        const r = await auth("poll", { secret: qr.secret });
        if (cancel) return;
        if (r.waiting) timer = window.setTimeout(poll, 2400);
        else {
          display(undefined);
          await signedIn(r);
        }
      } catch (e) {
        if (!cancel) {
          display(undefined);
          fail(message(e));
        }
      }
    };
    timer = window.setTimeout(poll, 2000);
    return () => {
      cancel = true;
      clearTimeout(timer);
    };
  }, [qr]);
  function scan() {
    change("scan");
    void action(async () => display(await auth("pair")));
  }
  function start(k: string) {
    change(k);
    void action(async () => {
      const data = await auth("start", { provider: k, mobile });
      if (mobile)
        sessionStorage.setItem(
          "bear-oauth",
          JSON.stringify({ provider: k, secret: data.secret }),
        );
      else setSecret(data.secret);
      openPlatform(data.url);
    });
  }
  function enter(e: React.FormEvent) {
    e.preventDefault();
    void action(async () => {
      if (social || mode === "sms") {
        await signedIn(
          await auth("finish", { provider: mode, phone, code, secret }),
        );
        return;
      }
      if (signup) {
        await signedIn(
          await auth("register", {
            user: user.trim(),
            password,
            secret: enroll,
            bind,
          }),
          password,
        );
        return;
      }
      if (
        navigator.onLine &&
        (opt.signup !== undefined || !mobile || window.isSecureContext)
      ) {
        try {
          const result = await auth("password", {
            user: user.trim(),
            password,
          });
          await signedIn(result, password);
          return;
        } catch (e) {
          if (
            opt.signup !== undefined &&
            !message(e).includes("仅支持已有账号")
          )
            throw e;
        }
      }
      await signedIn({ user: user.trim(), password });
    });
  }
  const title = approve
    ? "确认登录电脑"
    : enroll
      ? "完成账号绑定"
      : mode === "scan"
        ? "手机扫码"
        : signup
          ? "创建小熊账号"
          : "欢迎回来";
  const caption = approve
    ? "请核对电脑上的确认码，只授权你自己的设备。"
    : enroll
      ? "身份已验证。绑定已有账号可保留原有清单和账号数据。"
      : pair
        ? "登录或注册后，确认授权这台电脑。"
        : signup
          ? "设置账号和密码，在不同设备上使用同一份清单。"
          : "登录账号，继续你的清单。";
  return (
    <div className="loginPage">
      <section className="loginCard">
        <Scene />
        <form onSubmit={enter}>
          <div className="loginBrand">
            <img src="/bear-192.png" width="34" height="34" alt="" />
            小熊清单
            {opt.qr &&
              (!mobile || window.innerWidth >= 760) &&
              !enroll &&
              !approve && (
                <button
                  type="button"
                  className="qrSwitch"
                  disabled={busy}
                  onClick={() =>
                    mode === "scan" ? change("password") : scan()
                  }
                >
                  <QrCode size={17} />
                  {mode === "scan" ? "账号登录" : "扫码登录"}
                </button>
              )}
          </div>
          <h1>{title}</h1>
          <p>{caption}</p>
          {approve ? (
            <div className="pairBox">
              <b>{approve}</b>
              <button
                type="button"
                className="enter"
                disabled={busy}
                onClick={() =>
                  void action(async () => {
                    await requestAccount("", "member/approve", {
                      pair,
                      code: approve,
                    });
                    await ready();
                  })
                }
              >
                确认登录
              </button>
              <button type="button" onClick={() => void ready()}>
                仅在手机使用
              </button>
            </div>
          ) : (
            <>
              {mode === "scan" ? (
                <div className="pairBox">
                  {qr ? (
                    <>
                      <QRCodeSVG value={qr.url} size={184} marginSize={4} />
                      <strong>确认码 {qr.code}</strong>
                      <small>
                        用手机相机扫码，可注册新账号或登录原账号。二维码 3
                        分钟有效。
                      </small>
                    </>
                  ) : (
                    <ScanLine />
                  )}
                  <button type="button" disabled={busy} onClick={scan}>
                    刷新二维码
                  </button>
                </div>
              ) : (
                <>
                  {!enroll && opt.sms && (
                    <div className="authTabs">
                      {[
                        ["password", signup ? "账号注册" : "密码登录"],
                        ["sms", signup ? "短信注册" : "短信登录"],
                      ].map(([k, t]) => (
                        <button
                          type="button"
                          key={k}
                          disabled={busy}
                          aria-pressed={mode === k}
                          onClick={() => change(k)}
                        >
                          {t}
                        </button>
                      ))}
                    </div>
                  )}
                  {mode === "password" ? (
                    <>
                      <label>
                        账号
                        <span>
                          <UserRound />
                          <input
                            required
                            name="username"
                            autoComplete="username"
                            autoCapitalize="none"
                            spellCheck={false}
                            maxLength={creating ? 32 : 100}
                            placeholder={
                              creating ? "设置 3 至 32 位账号" : "请输入账号"
                            }
                            value={user}
                            onChange={(e) => setUser(e.target.value)}
                          />
                        </span>
                      </label>
                      <label>
                        密码
                        <span>
                          <LockKeyhole />
                          <input
                            required
                            name="password"
                            type={visible ? "text" : "password"}
                            autoComplete={
                              creating ? "new-password" : "current-password"
                            }
                            minLength={creating ? 10 : 1}
                            maxLength={creating ? 72 : 512}
                            placeholder={
                              creating ? "设置至少 10 位密码" : "请输入密码"
                            }
                            value={password}
                            onChange={(e) => setPassword(e.target.value)}
                          />
                          <button
                            type="button"
                            aria-label={visible ? "隐藏密码" : "显示密码"}
                            onClick={() => reveal(!visible)}
                          >
                            {visible ? <EyeOff /> : <Eye />}
                          </button>
                        </span>
                      </label>
                    </>
                  ) : (
                    <>
                      {mode === "sms" ? (
                        <label>
                          手机号
                          <span>
                            <Smartphone />
                            <input
                              required
                              autoComplete="tel-national"
                              inputMode="tel"
                              placeholder="请输入手机号码"
                              maxLength={11}
                              value={phone}
                              onChange={(e) => setPhone(e.target.value)}
                            />
                          </span>
                        </label>
                      ) : (
                        <p className="socialHint">
                          请在浏览器完成授权，填入页面显示的验证码。
                        </p>
                      )}
                      <label>
                        验证码
                        <span>
                          <LockKeyhole />
                          <input
                            required
                            inputMode="numeric"
                            autoComplete="one-time-code"
                            pattern="[0-9]{6}"
                            placeholder="6 位验证码"
                            maxLength={6}
                            value={code}
                            onChange={(e) => setCode(e.target.value)}
                          />
                          {mode === "sms" && (
                            <button
                              type="button"
                              className="sendCode"
                              disabled={busy || !!cooldown}
                              onClick={() =>
                                void action(async () => {
                                  await auth("sms", { phone });
                                  tick(60);
                                })
                              }
                            >
                              {cooldown ? cooldown + " 秒" : "获取验证码"}
                            </button>
                          )}
                        </span>
                      </label>
                    </>
                  )}
                  <button
                    className="enter"
                    type="submit"
                    disabled={busy || (social && !secret)}
                  >
                    {busy
                      ? "请稍候…"
                      : bind
                        ? "验证并绑定"
                        : creating && mode === "password"
                          ? "注册并登录"
                          : mode === "password"
                            ? "登录"
                            : "验证并继续"}
                    <ArrowRight />
                  </button>
                </>
              )}
              {opt.signup && (
                <div className="registerSwitch">
                  {creating ? "已有账号？" : "还没有账号？"}
                  <button type="button" disabled={busy} onClick={switchMode}>
                    {enroll
                      ? bind
                        ? "创建新账号"
                        : "绑定已有账号"
                      : signup
                        ? "去登录"
                        : "立即注册"}
                  </button>
                </div>
              )}
              {(enroll || social) && (
                <button
                  className="backAuth"
                  type="button"
                  onClick={() => {
                    guide("");
                    register(false);
                    link(false);
                    change("password");
                  }}
                >
                  返回登录
                </button>
              )}
              {!enroll && mode !== "scan" && providers.length > 0 && (
                <div className="authOther">
                  {providers.map(([k, t]) => (
                    <button
                      key={k}
                      className={k}
                      type="button"
                      disabled={busy}
                      onClick={() => start(k)}
                    >
                      <i>
                        {k === "wechat" ? (
                          <MessageCircle />
                        ) : k === "alipay" ? (
                          <Wallet />
                        ) : (
                          <Music2 />
                        )}
                      </i>
                      {t}
                    </button>
                  ))}
                </div>
              )}
            </>
          )}
          {error && (
            <p className="danger" role="alert">
              {error}
            </p>
          )}
        </form>
      </section>
    </div>
  );
}
