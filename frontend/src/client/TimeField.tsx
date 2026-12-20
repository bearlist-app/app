import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Clock3, ChevronDown } from "lucide-react";

type Props = {
  label: string;
  value?: string;
  disabled?: boolean;
  after?: string;
  placeholder?: string;
  onChange: (time: string) => void;
};
export function TimeField({
  label,
  value = "",
  after = "",
  disabled,
  placeholder = "选择时间",
  onChange,
}: Props) {
  const trigger = useRef<HTMLButtonElement>(null);
  const minute = useRef<HTMLInputElement>(null);
  const [place, position] = useState<{ left: number; top: number }>();
  const [h, hour] = useState("09"),
    [m, mins] = useState("00");
  const format = (v: string) => v.padStart(2, "0");
  const time = format(h) + ":" + format(m);
  const valid = h !== "" && m !== "" && +h < 24 && +m < 60;
  function hide() {
    position(undefined);
    trigger.current?.focus();
  }
  function apply(v: string) {
    if (v && v <= after) return;
    onChange(v);
    hide();
  }
  useEffect(() => {
    if (!place) return;
    function esc(e: KeyboardEvent) {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        hide();
      }
    }
    window.addEventListener("keydown", esc, true);
    return () => window.removeEventListener("keydown", esc, true);
  }, [place]);
  function part(v: string, set: (value: string) => void, max: number) {
    return (
      <input
        aria-label={max === 24 ? "小时" : "分钟"}
        autoFocus={max === 24}
        ref={max === 60 ? minute : null}
        inputMode="numeric"
        maxLength={2}
        value={v}
        onFocus={(e) => e.target.select()}
        onChange={(e) => {
          const next = e.target.value.replace(/[^0-9]/g, "");
          set(next);
          if (max === 24 && next.length === 2 && +next < 24)
            minute.current?.focus();
        }}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            set(
              format(String((+v + (e.key === "ArrowUp" ? 1 : -1) + max) % max)),
            );
          }
        }}
      />
    );
  }
  return (
    <>
      <button
        type="button"
        className="timeTrigger"
        ref={trigger}
        disabled={disabled}
        aria-label={label}
        aria-expanded={!!place}
        onClick={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          const initial =
            value || (!after || after < "09:00" ? "09:00" : after);
          hour(initial.slice(0, 2));
          mins(initial.slice(3));
          position({
            left: Math.max(
              8,
              Math.min(rect.right - 266, window.innerWidth - 274),
            ),
            top: Math.max(
              8,
              Math.min(rect.bottom + 7, window.innerHeight - 274),
            ),
          });
        }}
      >
        <Clock3 size={16} />
        <span>{value || placeholder}</span>
        <ChevronDown size={14} />
      </button>
      {place &&
        createPortal(
          <div
            className="timeShade"
            onMouseDown={(e) => {
              e.stopPropagation();
              if (e.target === e.currentTarget) hide();
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div
              className="timePanel"
              role="dialog"
              aria-label={"选择" + label}
              style={place}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  if (valid) apply(time);
                }
              }}
            >
              <div className="timeTop">
                <b>{label}</b>
                <button type="button" onClick={hide}>
                  取消
                </button>
              </div>
              <div className="timeParts">
                {part(h, hour, 24)}
                <b>:</b>
                {part(m, mins, 60)}
              </div>
              <div className="presets">
                {["08:00", "09:00", "12:00", "14:00", "18:00", "21:00"].map(
                  (v) => (
                    <button
                      type="button"
                      key={v}
                      aria-pressed={time === v}
                      disabled={v <= after}
                      onClick={() => apply(v)}
                    >
                      {v}
                    </button>
                  ),
                )}
              </div>
              {(!valid || time <= after) && (
                <small role="alert">
                  {!valid
                    ? "请输入 00:00 至 23:59 之间的时间"
                    : "结束时间须晚于开始时间"}
                </small>
              )}
              <div className="timeTop">
                <button type="button" onClick={() => apply("")}>
                  {placeholder === "不提醒" ? "不提醒" : "清除"}
                </button>
                <button
                  type="button"
                  className="primary"
                  disabled={!valid || time <= after}
                  onClick={() => apply(time)}
                >
                  确定
                </button>
              </div>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
