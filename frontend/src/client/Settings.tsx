import { useState, useEffect, useRef } from "react";
import {
  Cloud,
  Smartphone,
  LogOut,
  CloudCheck,
  PanelsTopLeft,
  Database,
  Keyboard,
  ArrowDownToLine,
  RefreshCw,
  HardDrive,
  Users,
  Clock,
} from "lucide-react";
import pkg from "../../package.json";
import { mobile } from "../mobile/mobile";
import { SettingsExtension } from "./extensions";
import { Updates } from "./Updates";
import { WidgetSettings } from "./WidgetSettings";
import type { WidgetControls } from "./Widget";
import { api, get, save, sync, logout, schedule, importLocal } from "./store";

// The Android shell appends the signed package version. Cloud builds of
// the PWA ship independently, so identify the loaded bundle there.
const androidVersion = /\bBearListAndroid\/(\d+\.\d+\.\d+)\b/.exec(
  navigator.userAgent,
)?.[1];
const webBuild = /\/index-([\w-]+)\.js$/.exec(import.meta.url)?.[1];

const tabs = [
  ["账号与同步", Cloud],
  ["桌面小组件", PanelsTopLeft],
  ["软件更新", ArrowDownToLine],
  ["本机数据", Database],
  ["快捷键", Keyboard],
] as const;

function Account() {
  const state = get();
  const [error, fail] = useState("");
  if (!state.user) return <p>当前使用本机数据。</p>;
  return (
    <>
      <SettingsExtension account={state.user} />
      <h3>数据同步</h3>
      <section className={mobile ? "accountBox" : "prefGroup"}>
        <label className="prefLine">
          <span>
            {mobile && <Clock size={18} />}同步方式
            <small>
              {mobile
                ? state.interval === 0
                  ? "仅在点击「立即同步」时同步清单。"
                  : state.interval === -1
                    ? "编辑后自动同步，回到前台时同步最新清单。"
                    : "登录时同步一次，后台运行时可能暂停。"
                : state.interval === 0
                  ? state.manualOnly
                    ? "已在安装时选择仅手动同步和检查更新。"
                    : "点击「立即同步」时同步清单和小组件开关。"
                  : state.interval === -1
                    ? "登录、编辑、重连、返回窗口及每分钟自动同步。"
                    : "登录时同步一次，随后按所选间隔同步。"}
            </small>
          </span>
          <select
            aria-label="同步方式"
            disabled={state.manualOnly}
            value={state.interval}
            onChange={(e) => schedule(Number(e.target.value))}
          >
            <option value={-1}>智能同步</option>
            <option value={0}>仅手动</option>
            {[1, 5, 15, 30, 60].map((n) => (
              <option key={n} value={n}>
                每 {n} 分钟
              </option>
            ))}
          </select>
        </label>
        <div className="prefLine accountName">
          <div role="status">
            {state.error || error ? (
              <small className="danger">{state.error || error}</small>
            ) : state.busy ? (
              "正在同步…"
            ) : state.pending ? (
              "有待同步的更改"
            ) : state.last ? (
              <span className="syncOK">
                <CloudCheck size={16} />
                已同步
              </span>
            ) : (
              "尚未同步"
            )}
            {state.last && <small>上次同步 {state.last}</small>}
          </div>
          <button className="primary" onClick={sync} disabled={state.busy}>
            <RefreshCw size={15} />
            立即同步
          </button>
        </div>
      </section>
      {!mobile && (
        <>
          <h3>当前设备</h3>
          <div className="prefGroup">
            <div className="prefLine">
              <div>
                已登录 · {state.user}
                <small>退出后，本机清单仍按账号保留。</small>
              </div>
              <button
                className="prefBtn danger"
                disabled={state.busy}
                onClick={() => void logout().catch((e) => fail(String(e)))}
              >
                退出登录
              </button>
            </div>
          </div>
        </>
      )}
    </>
  );
}

function LocalData() {
  const state = get();
  const [legacy, setLegacy] = useState(false);
  const [error, fail] = useState("");
  useEffect(() => {
    void api
      ?.LegacyAvailable?.()
      .then(setLegacy)
      .catch((e) => fail(String(e)));
  }, []);
  return (
    <>
      {legacy && (
        <button
          className="blue"
          onClick={() => {
            if (
              confirm(
                "确认将旧版个人清单合并至当前账号 " +
                  state.user +
                  "？同步后将上传到当前服务器。",
              )
            )
              void importLocal()
                .then(() => setLegacy(false))
                .catch((e) => fail(String(e)));
          }}
        >
          导入旧版个人清单
        </button>
      )}
      {mobile ? (
        <p>
          {androidVersion
            ? "卸载应用或清除本机数据前，请先同步清单。"
            : "清除浏览器数据前，请先同步清单。可从浏览器菜单添加到主屏幕。"}
        </p>
      ) : (
        <div className="prefGroup">
          <div className="prefLine">
            <div>
              数据存储
              <small>本机与云端清单文件以明文保存，请妥善保管设备。</small>
            </div>
            <HardDrive size={18} />
          </div>
          <div className="prefLine">
            <div>
              账号隔离<small>退出登录后，本机清单仍按账号分别保留。</small>
            </div>
            <Users size={18} />
          </div>
        </div>
      )}
      {state.items.some((r) => r.demo) && (
        <button
          className="danger"
          onClick={() => {
            if (confirm("清除所有未编辑的示例任务？"))
              save(state.items.filter((r) => !r.demo));
          }}
        >
          清除示例任务
        </button>
      )}
      {error && (
        <p className="danger" role="alert">
          {error}
        </p>
      )}
    </>
  );
}
function Shortcuts() {
  const [platform, setPlatform] = useState(
    navigator.platform.includes("Mac")
      ? "macOS"
      : navigator.platform.includes("Linux")
        ? "Linux"
        : "Windows",
  );
  return (
    <>
      <div className="keyPlatforms">
        {["Windows", "macOS", "Linux"].map((name) => (
          <button
            key={name}
            aria-pressed={name === platform}
            onClick={() => setPlatform(name)}
          >
            {name}
          </button>
        ))}
      </div>
      <div className="prefGroup">
        {["搜索", "新建任务", "返回或关闭弹窗"].map((name, i) => (
          <div className="prefLine" key={name}>
            {name}
            <span>
              {i !== 2 && (
                <>
                  <kbd>{platform === "macOS" ? "⌘" : "Ctrl"}</kbd> +{" "}
                </>
              )}
              <kbd>{["K", "N", "Esc"][i]}</kbd>
            </span>
          </div>
        ))}
      </div>
    </>
  );
}

export function Settings({ widgets }: { widgets: WidgetControls }) {
  const [tab, setTab] = useState(0);
  const body = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (body.current) body.current.scrollTop = 0;
  }, [tab]);
  const state = get();
  const [logoutError, setLogoutError] = useState("");
  if (mobile)
    return (
      <div className="phonePrefContent">
        <Account />
        <h3>应用信息</h3>
        <section className="phoneAppInfo">
          <div className="prefLine mobileVersion">
            <span>
              <Smartphone size={18} />
              当前版本
            </span>
            <b>
              {androidVersion
                ? "Android · " + androidVersion
                : "网页版 · " + (webBuild || "开发构建")}
            </b>
          </div>
          <div className="phoneStorage">
            <span>
              <HardDrive size={18} />
              本机数据
            </span>
            <LocalData />
          </div>
        </section>
        {state.user && (
          <button
            className="phoneLogout"
            disabled={state.busy}
            onClick={() =>
              void logout().catch((e) => setLogoutError(String(e)))
            }
          >
            <LogOut size={17} />
            退出登录
          </button>
        )}
        {logoutError && (
          <p role="alert" className="danger">
            {logoutError}
          </p>
        )}
      </div>
    );
  return (
    <>
      <aside className="prefSidebar">
        <h2>设置</h2>
        {tabs.map(([name, Icon], i) => (
          <button
            key={name}
            aria-current={tab === i}
            title={name}
            aria-label={name}
            onClick={() => setTab(i)}
          >
            <Icon size={18} />
            <span>{name}</span>
          </button>
        ))}
        <div className="prefBrand">
          <img width={32} height={32} src="/bear-192.png" alt="" />
          <span>
            小熊日程<small>版本 {pkg.version}</small>
          </span>
        </div>
      </aside>
      <div className="prefBody" ref={body}>
        <div hidden={tab !== 0}>
          <h2>账号与同步</h2>
          <p>管理当前账号、会员和清单同步方式。</p>
          <Account />
        </div>
        {tab === 1 && <WidgetSettings controls={widgets} />}
        {tab === 2 && (
          <>
            <h2>软件更新</h2>
            <p>查看此设备的客户端版本。</p>
            <Updates />
            <h3>自动检查</h3>
            <div className="prefGroup">
              <div className="prefLine">
                <div>
                  检查频率
                  <small>
                    {state.manualOnly
                      ? "安装时已选择仅手动检查更新。"
                      : "启动时检查一次，之后每 6 小时自动检查。"}
                  </small>
                </div>
                <Clock size={18} />
              </div>
            </div>
          </>
        )}
        {tab === 3 && (
          <>
            <h2>本机数据</h2>
            <p>查看清单的保存方式和旧版数据导入选项。</p>
            <LocalData />
          </>
        )}
        {tab === 4 && (
          <>
            <h2>快捷键</h2>
            <p>查看各桌面平台的常用快捷操作。</p>
            <Shortcuts />
          </>
        )}
      </div>
    </>
  );
}
