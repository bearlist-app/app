import { useEffect, useRef, useState } from "react";
import { CheckCircle2, Monitor, RefreshCw, ScanLine, X } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { inviteCode } from "./inviteLink";
import { requestAccount } from "./store";
import "./pairing.css";

type Ticket = { url: string; secret: string };
type Account = { user: string; password: string };
const pairing = (op: string, body: object) =>
  requestAccount("", "auth/" + op, body);
const describe = (e: unknown) => String(e).replace(/^Error: /, "");
const cancelTicket = (secret: string) =>
  pairing("poll", { secret, cancel: true }).catch(() => {});

export function DesktopPairing({
  signIn,
}: {
  signIn: (a: Account) => Promise<void>;
}) {
  const [ticket, setTicket] = useState<Ticket>();
  const [status, setStatus] = useState("loading");
  const [error, setError] = useState("");
  const [generation, refresh] = useState(0);
  const previous = useRef("");
  const sign = useRef(signIn);
  sign.current = signIn;
  useEffect(() => {
    let stopped = false,
      timer = 0,
      secret = "";
    const poll = async () => {
      try {
        const result = await pairing("poll", { secret });
        if (stopped) return;
        if (result.cancelled) {
          secret = "";
          setStatus("cancelled");
          return;
        }
        if (result.waiting) {
          setStatus(result.scanned ? "scanned" : "ready");
          timer = window.setTimeout(poll, 1400);
          return;
        }
        if (!result.user || !result.password)
          throw Error("登录请求已结束，请重新扫码");
        secret = "";
        setStatus("signing");
        await sign.current(result);
      } catch (e) {
        if (!stopped) {
          setStatus("error");
          setError(describe(e));
        }
      }
    };
    setStatus("loading");
    setError("");
    setTicket(undefined);
    void pairing("pair", { secret: previous.current })
      .then((t: Ticket) => {
        if (stopped) {
          void cancelTicket(t.secret);
          return;
        }
        previous.current = secret = t.secret;
        setTicket(t);
        setStatus("ready");
        timer = window.setTimeout(poll, 1000);
      })
      .catch((e) => {
        if (!stopped) {
          setError(describe(e));
          setStatus("error");
        }
      });
    return () => {
      stopped = true;
      window.clearTimeout(timer);
      if (secret) void cancelTicket(secret);
    };
  }, [generation]);
  return (
    <div className="pairBox" aria-live="polite">
      {status === "ready" && ticket ? (
        <>
          <QRCodeSVG
            className="loginQR"
            title="电脑登录二维码"
            value={ticket.url}
            size={224}
            marginSize={4}
          />
          <strong>用手机上的小熊日程扫一扫</strong>
          <small>
            登录后点击右上角的扫一扫，在手机上确认登录。二维码 3 分钟有效。
          </small>
        </>
      ) : (
        <div className="pairState">
          {status === "scanned" || status === "signing" ? (
            <CheckCircle2 />
          ) : (
            <ScanLine />
          )}
          <strong>
            {status === "scanned"
              ? "已扫码，请在手机上确认"
              : status === "signing"
                ? "已确认，正在登录…"
                : status === "cancelled"
                  ? "手机已取消登录"
                  : status === "error"
                    ? error
                    : "正在获取二维码…"}
          </strong>
        </div>
      )}
      {status !== "loading" && status !== "signing" && (
        <button type="button" onClick={() => refresh((g) => g + 1)}>
          <RefreshCw size={15} />
          刷新二维码
        </button>
      )}
    </div>
  );
}

export function readPairLink(raw: string) {
  try {
    const url = new URL(raw);
    if (
      url.origin !== location.origin ||
      url.pathname !== "/app" ||
      url.search ||
      url.username ||
      url.password
    )
      return "";
    return url.hash.match(/^#pair=([a-f0-9]{32})$/)?.[1] || "";
  } catch {
    return "";
  }
}

function Camera({
  read,
  onInvite,
}: {
  read: (id: string) => void;
  onInvite: (code: string) => void;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const [error, fail] = useState("");
  const [retry, again] = useState(0);
  useEffect(() => {
    let stopped = false,
      stream: MediaStream | undefined,
      timer = 0;
    const player = video.current!;
    const stop = () => {
      stream?.getTracks().forEach((t) => t.stop());
      player.srcObject = null;
      clearTimeout(timer);
    };
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
    let jsQR: typeof import("jsqr").default;
    const frame = () => {
      if (stopped) return;
      if (player.readyState >= 2 && player.videoWidth) {
        const size = Math.min(player.videoWidth, player.videoHeight);
        const n = Math.min(size, 720);
        if (canvas.width !== n) canvas.width = canvas.height = n;
        ctx.drawImage(
          player,
          (player.videoWidth - size) / 2,
          (player.videoHeight - size) / 2,
          size,
          size,
          0,
          0,
          n,
          n,
        );
        const qr = jsQR(ctx.getImageData(0, 0, n, n).data, n, n, {
          inversionAttempts: "dontInvert",
        });
        if (qr) {
          stop();
          const code = inviteCode(qr.data, location.origin);
          if (code) {
            onInvite(code);
            return;
          }
          const id = readPairLink(qr.data);
          if (id) read(id);
          else fail("请扫描当前服务的登录码或清单邀请码。");
          return;
        }
      }
      timer = window.setTimeout(frame, 180);
    };
    const start = async () => {
      try {
        jsQR = (await import("jsqr")).default;
        if (stopped) return;
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: "environment" } },
          audio: false,
        });
        if (stopped) {
          stop();
          return;
        }
        player.srcObject = stream;
        await player.play();
        frame();
      } catch {
        stop();
        if (!stopped)
          fail(
            "无法打开摄像头。请允许相机权限，或在手机浏览器中打开小熊日程重试。",
          );
      }
    };
    void start();
    const hide = () => {
      if (document.hidden) {
        stopped = true;
        stop();
        fail("相机已暂停，点击重新扫描。");
      }
    };
    document.addEventListener("visibilitychange", hide);
    return () => {
      stopped = true;
      stop();
      document.removeEventListener("visibilitychange", hide);
    };
  }, [retry, read]);
  return (
    <>
      <h2>扫一扫</h2>
      {error ? (
        <>
          <p role="alert">{error}</p>
          <button
            className="pairAccept"
            onClick={() => {
              fail("");
              again((n) => n + 1);
            }}
          >
            重新扫描
          </button>
        </>
      ) : (
        <>
          <video
            ref={video}
            autoPlay
            muted
            playsInline
            aria-label="扫码取景框"
          />
          <p>扫描清单邀请或电脑登录二维码</p>
        </>
      )}
    </>
  );
}

type Device = { user: string; device: string; expires: number };
export function PhonePairing({
  initial,
  onInvite,
  close,
}: {
  initial: string;
  onInvite: (code: string) => void;
  close: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [id, scan] = useState(initial);
  const [device, setDevice] = useState<Device>();
  const [error, fail] = useState("");
  const [status, setStatus] = useState<"idle" | "busy" | "done">("idle");
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  useEffect(() => {
    if (!id) return;
    let off = false;
    void requestAccount("", "member/approve", { pair: id, action: "scan" })
      .then((r) => {
        if (!off) {
          if (!r.user || !r.device) {
            fail("请更新同步服务后重新扫码");
            return;
          }
          setDevice(r);
        }
      })
      .catch((e) => {
        if (!off) fail(describe(e));
      });
    return () => {
      off = true;
    };
  }, [id]);
  useEffect(() => {
    if (!device || status !== "idle") return;
    const timer = setTimeout(
      () => fail("二维码已过期，请在电脑上刷新后重试。"),
      device.expires * 1000,
    );
    return () => clearTimeout(timer);
  }, [device, status]);
  async function act(approve: boolean) {
    if (status === "busy") return;
    if (!id || status === "done" || error) {
      close();
      return;
    }
    setStatus("busy");
    try {
      await requestAccount("", "member/approve", {
        pair: id,
        action: approve ? "confirm" : "cancel",
      });
      if (!approve) {
        close();
        return;
      }
      setStatus("done");
    } catch (e) {
      setStatus("idle");
      fail(describe(e));
    }
  }
  return (
    <dialog
      ref={dialog}
      className="scanDialog"
      onCancel={(e) => {
        e.preventDefault();
        void act(false);
      }}
      aria-label="授权电脑登录"
    >
      <button
        type="button"
        className="pairClose"
        aria-label="关闭"
        disabled={status === "busy"}
        onClick={() => void act(false)}
      >
        <X />
      </button>
      {!id ? (
        <Camera read={scan} onInvite={onInvite} />
      ) : status === "done" ? (
        <>
          <CheckCircle2 className="pairSymbol" />
          <h2>已确认登录</h2>
          <p>请回到电脑上继续使用小熊日程。</p>
        </>
      ) : error ? (
        <p role="alert">{error}</p>
      ) : device ? (
        <>
          <Monitor className="pairSymbol" />
          <h2>确认登录电脑？</h2>
          <p>
            将使用账号 <strong>{device.user}</strong> 登录
          </p>
          <div className="pairDevice">{device.device}</div>
          <p>仅当你正在这台电脑上登录时才确认。请勿授权他人发送的二维码。</p>
          <button
            type="button"
            className="pairAccept"
            disabled={status === "busy"}
            onClick={() => void act(true)}
          >
            确认登录
          </button>
        </>
      ) : (
        <p>正在核对登录请求…</p>
      )}
      <button
        type="button"
        className="pairDismiss"
        disabled={status === "busy"}
        onClick={() => void act(false)}
      >
        {status === "done"
          ? "完成"
          : error
            ? "关闭提示"
            : id
              ? "取消登录"
              : "取消"}
      </button>
    </dialog>
  );
}
