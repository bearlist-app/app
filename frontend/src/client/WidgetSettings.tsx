import { useState } from "react";
import {
  ArrowLeft,
  CalendarDays,
  CalendarHeart,
  ChevronRight,
  Ellipsis,
  Flame,
  Grid2X2,
  ListChecks,
  RotateCcw,
  Square,
} from "lucide-react";
import { defaults, types, type WidgetControls } from "./Widget";

const badges: Record<string, [typeof Flame, string]> = {
  task: [ListChecks, "#4669ee"],
  calendar: [CalendarDays, "#ed8832"],
  matrix: [Grid2X2, "#8e65db"],
  habit: [Flame, "#12a77a"],
  anniversary: [CalendarHeart, "#e25e7e"],
};
const samples: Record<string, string[]> = {
  task: ["核对发文附件", "整理会议纪要"],
  calendar: ["团队例会", "项目评审"],
  matrix: ["确认项目排期", "回复邮件"],
  habit: ["阅读 20 分钟", "晨间散步"],
  anniversary: ["结婚纪念日", "生日"],
};

function Switch({
  label,
  checked,
  disabled,
  change,
}: {
  label: string;
  checked: boolean;
  disabled?: boolean;
  change: (v: boolean) => void;
}) {
  return (
    <button
      className="prefSwitch"
      type="button"
      aria-label={label}
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => change(!checked)}
    />
  );
}
function Corner() {
  return (
    <div className="prefPicture" aria-hidden="true">
      <svg viewBox="0 0 190 95">
        <circle cx="62" cy="42" r="9" fill="#fff6d5" />
        <path fill="#a8b0c4" d="M0 44Q55 57 86 48T190 41V95H0" />
        <path fill="#6a88ac" d="M0 58Q63 66 114 53T190 61V95H0" />
        <path fill="#7e9db5" d="M0 61H190V95H0Z" />
        <path
          fill="#496882"
          d="M0 47Q40 63 78 68Q15 74 0 82M190 63Q156 75 58 95H190"
        />
      </svg>
      <div>
        <b />
        <i />
        <span />
        <span />
        <span />
      </div>
    </div>
  );
}
export function WidgetSettings({ controls: c }: { controls: WidgetControls }) {
  const [kind, open] = useState("");
  function control(id: string) {
    return (
      <Switch
        label={types[id] + "小组件"}
        checked={c.opened.includes(id)}
        disabled={c.pending.includes(id)}
        change={(v) => void c.toggle(id, v)}
      />
    );
  }
  if (!kind)
    return (
      <>
        <h2>桌面小组件</h2>
        <p>开关随账号同步，位置和尺寸仅保存在本机。</p>
        {c.syncStatus && <p role="status">{c.syncStatus}</p>}
        <div className="prefHero">
          <div>
            <b>默认布局</b>
            <p>桌面右上角　·　280 × 530</p>
            <button
              className="blue"
              onClick={() => {
                if (
                  confirm(
                    "将所有小组件恢复为默认尺寸和位置？同时开启时会分开放置。",
                  )
                )
                  c.resetLayout();
              }}
            >
              <RotateCcw size={15} />
              恢复默认布局
            </button>
          </div>
          <Corner />
        </div>
        <h3>
          小组件列表
          <small>
            已开启 {c.opened.length} / {Object.keys(types).length}
          </small>
        </h3>
        <div className="prefGroup">
          {Object.entries(types).map(([id, name]) => {
            const [Icon, color] = badges[id];
            return (
              <div key={id} className="prefItem">
                <button
                  className="prefName"
                  aria-label={name + "选项"}
                  onClick={() => open(id)}
                >
                  <span style={{ color, backgroundColor: color + "18" }}>
                    <Icon size={18} />
                  </span>
                  {name}
                  <ChevronRight className="prefArrow" size={18} />
                </button>
                {control(id)}
              </div>
            );
          })}
        </div>
      </>
    );
  const p = c.preferences(kind);
  const change = (patch: Partial<typeof defaults>) => c.storePrefs(kind, patch);
  return (
    <>
      <h2>
        <button aria-label="返回小组件列表" onClick={() => open("")}>
          <ArrowLeft size={18} />
        </button>
        {types[kind]}小组件
      </h2>
      <p>调整当前小组件的显示效果。</p>
      <div className="prefOptions">
        <div className="prefGroup">
          <div className="prefLine">显示小组件{control(kind)}</div>
          <label className="prefLine">
            外观
            <select
              value={p.mode}
              onChange={(e) => change({ mode: e.target.value })}
            >
              <option value="dark">深色</option>
              <option value="light">浅色</option>
              <option value="theme">跟随主窗口</option>
            </select>
          </label>
          <label className="prefLine">
            字号
            <select
              value={p.size}
              onChange={(e) => change({ size: +e.target.value })}
            >
              {[13, 15, 17, 19].map((v) => (
                <option key={v} value={v}>
                  {v} px
                </option>
              ))}
            </select>
          </label>
          <label className="prefLine prefRange">
            <span>背景不透明度</span>
            {p.opacity}%
            <input
              aria-label="背景不透明度"
              type="range"
              min="35"
              max="100"
              step="5"
              value={p.opacity}
              onChange={(e) => change({ opacity: +e.target.value })}
            />
          </label>
          {kind !== "habit" && (
            <div className="prefLine">
              显示日期
              <Switch
                label="显示日期"
                checked={p.dates}
                change={(dates) => change({ dates })}
              />
            </div>
          )}
          <div className="prefLine">
            锁定位置和大小
            <Switch
              label="锁定位置和大小"
              checked={p.locked}
              change={(locked) => change({ locked })}
            />
          </div>
        </div>
        <div className="prefSample">
          <div
            className="widget"
            data-mode={p.mode}
            style={
              {
                "--alpha": p.opacity / 100,
                fontSize: p.size,
              } as React.CSSProperties
            }
          >
            <b>
              {kind === "task" ? "今日" : types[kind]}
              <Ellipsis size={18} />
            </b>
            {samples[kind].map((name, i) => (
              <div key={name}>
                <Square size={15} />
                <span>{name}</span>
                {p.dates && kind !== "habit" && (
                  <small>{i ? "明天" : "今天"}</small>
                )}
              </div>
            ))}
          </div>
          <small>文字与颜色预览</small>
        </div>
      </div>
      <button className="blue restorePrefs" onClick={() => change(defaults)}>
        <RotateCcw size={15} />
        恢复默认设置
      </button>
    </>
  );
}
