import { useSyncExternalStore } from "react";
import { api, manualTransfers, prepareUpdate } from "./store";
import pkg from "../../package.json";
import { Download, RefreshCw, X } from "lucide-react";
import {
  androidStatus,
  androidUpdates,
  checkAndroid,
  openAndroidDownload,
  snoozeAndroid,
  startAndroidUpdates,
  subscribeAndroid,
} from "./androidUpdates";
import "./updates.css";

let status = {
  busy: false,
  ready: "",
  message: "",
  dismissed: false,
  manual: false,
};
const listeners = new Set<() => void>();
function subscribe(fn: () => void) {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}
function set(p: Partial<typeof status>) {
  status = { ...status, ...p };
  listeners.forEach((fn) => fn());
}
async function check() {
  if (!api?.CheckUpdate || status.busy) return;
  set({ busy: true, message: "正在检查并下载可用更新…" });
  try {
    const ready = await api.CheckUpdate();
    set({
      ready,
      message: ready ? "新版本 " + ready + " 已就绪" : "当前已是最新版本",
      dismissed: ready === status.ready && status.dismissed,
    });
  } catch {
    set({ message: "无法获取或验证更新，请稍后重试" });
  } finally {
    set({ busy: false });
  }
}
async function install() {
  if (!api || status.busy || !status.ready) return;
  if (!confirm("现在退出小熊日程并打开系统安装程序？请先保存未提交的编辑。"))
    return;
  set({ busy: true, message: "正在验证更新…" });
  try {
    await prepareUpdate();
    await api.InstallUpdate(status.ready);
  } catch (e) {
    set({ busy: false, message: String(e) });
  }
}

export async function startUpdates() {
  if (androidUpdates) return startAndroidUpdates();
  if (!api?.CheckUpdate) return;
  if (await manualTransfers) return set({ manual: true });
  void check();
  window.setInterval(check, 6 * 60 * 60 * 1000);
}
export function AndroidUpdate({ notice = false }: { notice?: boolean }) {
  const { show, busy, message, version } = useSyncExternalStore(
    subscribeAndroid,
    androidStatus,
  );
  if (notice && !show) return null;
  return (
    <section
      className={notice ? "apkUpdate apkNotice" : "apkUpdate"}
      aria-label={notice ? "更新提醒" : "软件更新"}
    >
      <div role="status">
        <b>{version ? "发现新版本 " + version : "软件更新"}</b>
        <small>{notice ? "下载后直接覆盖安装" : message}</small>
      </div>
      {notice ? (
        <button aria-label="稍后提醒" onClick={snoozeAndroid}>
          <X size={18} />
        </button>
      ) : version ? (
        <button
          disabled={busy}
          aria-label="检查更新"
          title="检查更新"
          onClick={checkAndroid}
        >
          <RefreshCw size={17} />
        </button>
      ) : (
        <button disabled={busy} onClick={checkAndroid}>
          检查更新
        </button>
      )}
      {version && (
        <button className="primary" onClick={openAndroidDownload}>
          去更新
        </button>
      )}
    </section>
  );
}
export function Updates({ notice = false }: { notice?: boolean }) {
  const { ready, message, busy, dismissed } = useSyncExternalStore(
    subscribe,
    () => status,
  );
  if (androidUpdates) return <AndroidUpdate notice={notice} />;
  if (notice && (!api?.CheckUpdate || !ready || dismissed || busy)) return null;
  return (
    <section
      className={notice ? "bearUpdate updateNotice" : "bearUpdate"}
      aria-label={notice ? "更新提醒" : "软件更新"}
    >
      {notice ? (
        <Download size={18} />
      ) : (
        <img src="/bear-192.png" alt="" width={46} height={46} />
      )}
      <div>
        <b>{notice ? "小熊日程有新版本" : "小熊日程 · " + pkg.version}</b>
        <small role="status">
          {message ||
            (!api?.CheckUpdate
              ? "请在桌面客户端检查更新"
              : status.manual
                ? "已启用手动检查"
                : "已启用自动检查")}
        </small>
      </div>
      <button
        className="blue"
        disabled={busy || !api?.CheckUpdate}
        onClick={ready ? install : check}
      >
        {ready ? "立即安装" : "检查更新"}
      </button>
      {notice && (
        <button aria-label="稍后安装" onClick={() => set({ dismissed: true })}>
          <X size={16} />
        </button>
      )}
    </section>
  );
}
