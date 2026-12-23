import { TimeField } from "./TimeField";
import { useState, type ReactNode } from "react";
import {
  CalendarDays,
  Check,
  ChevronDown,
  Flag,
  Hash,
  Plus,
  Bell,
  NotebookPen,
  Trash2,
  X,
  Undo2,
  Inbox,
} from "lucide-react";
import {
  type Item,
  labels,
  priority,
  pretty,
  uid,
  shift,
  remove,
} from "./model";
import { isTeam } from "./rules";
import { edit, save, canEditTeam, get } from "./store";

export function Tick({
  done,
  level = 0,
  onClick,
  title = "完成任务",
  disabled = false,
}: {
  done?: boolean;
  level?: number;
  onClick: () => void;
  title?: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={!!done}
      aria-label={title}
      disabled={disabled}
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      className={"tick " + (done ? "checked" : "")}
      style={
        done
          ? {}
          : {
              borderColor: priority[level],
              backgroundColor: level ? priority[level] + "0c" : "",
            }
      }
    >
      {done && <Check size={13} strokeWidth={3} />}
    </button>
  );
}
export function Pick({
  children,
  value,
  options,
  onChange,
  label,
}: {
  children: ReactNode;
  value: string;
  options: string[][];
  onChange: (v: string) => void;
  label: string;
}) {
  return (
    <label className="pick" title={label}>
      {children}
      <select
        aria-label={label}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      >
        {options.map(([v, t]) => (
          <option key={v} value={v}>
            {t}
          </option>
        ))}
      </select>
    </label>
  );
}
export function FlagPick({
  value = 0,
  set,
}: {
  value?: number;
  set: (n: number) => void;
}) {
  return (
    <Pick
      label="优先级"
      options={labels.map((l, i) => [String(i), l]).reverse()}
      value={String(value)}
      onChange={(n) => set(+n)}
    >
      <Flag
        size={18}
        color={priority[value]}
        fill={value ? priority[value] : "none"}
      />
    </Pick>
  );
}
import { Alarms, Extras } from "./Advanced";
export function Editor({
  open,
  r,
  today,
  lists,
  close,
}: {
  open: (id: string) => void;
  r: Item;
  today: string;
  lists: Item[];
  close: () => void;
}) {
  const [dateOpen, toggle] = useState(false),
    [sub, setSub] = useState("");
  const [alertId, alertFor] = useState("");
  const list = lists.find((l) => l.id === r.list);
  const steps = r.steps || [];
  const locked = isTeam(r) && !canEditTeam(r);
  const readOnly = r.trash || locked;
  const patch = (p: Partial<Item>) => edit(r.id, p);
  const date =
    r.date === today
      ? "今天"
      : r.date === shift(today, 1)
        ? "明天"
        : r.date
          ? pretty(r.date)
          : "设置日期";
  const del = () => {
    if (r.trash) {
      if (!confirm("永久删除这项任务？此操作无法撤销。")) return;
      save(get().items.map((t) => (t.id === r.id ? remove(t) : t)));
    } else patch({ trash: true });
    close();
  };
  return (
    <aside className="editor">
      <header className="editbar">
        <button
          className={"datebtn " + (r.date ? "blue" : "")}
          onClick={() => toggle(!dateOpen)}
          disabled={readOnly}
        >
          <CalendarDays size={18} />
          {date} {r.time}
          {r.endDate && r.endDate !== r.date ? " → " + pretty(r.endDate) : ""}
          {r.end ? "–" + r.end : ""}
        </button>
        <div className="grow" />
        {!readOnly && (
          <FlagPick
            value={r.priority}
            set={(priority) => patch({ priority })}
          />
        )}
        <button className="icon" title="关闭详情" onClick={close}>
          <X />
        </button>
      </header>
      {dateOpen && (
        <div className="dates">
          <div className="line">
            开始
            <input
              type="date"
              aria-label="日期"
              value={r.date || ""}
              onChange={(e) =>
                patch({
                  date: e.target.value,
                  ...(!e.target.value
                    ? { time: "", end: "", repeat: "", reminder: "" }
                    : {}),
                })
              }
            />
          </div>
          <div className="line">
            结束
            <input
              type="date"
              aria-label="结束日期"
              min={r.date}
              disabled={!r.date}
              value={r.endDate || r.date || ""}
              onChange={(e) => patch({ endDate: e.target.value })}
            />
          </div>
          <div className="line">
            <TimeField
              label="时间"
              placeholder="开始时间"
              value={r.time}
              onChange={(time) =>
                patch({
                  date: r.date || today,
                  time,
                  end:
                    time &&
                    ((r.endDate || "") > (r.date || "") || time < (r.end || ""))
                      ? r.end
                      : "",
                  reminder: time ? r.reminder : "",
                })
              }
            />
            至
            <TimeField
              label="结束时间"
              placeholder="结束时间"
              disabled={!r.time}
              after={r.endDate && r.endDate !== r.date ? "" : r.time}
              value={r.end}
              onChange={(end) => patch({ end })}
            />
          </div>
          <div className="line">
            <select
              aria-label="重复"
              value={r.repeat || ""}
              onChange={(e) =>
                patch({ date: r.date || today, repeat: e.target.value })
              }
            >
              <option value="">不重复</option>
              <option value="day">每天</option>
              <option value="work">工作日</option>
              <option value="week">每周</option>
              <option value="month">每月</option>
              <option value="year">每年</option>
            </select>
            <span>
              {r.time
                ? "已选 " +
                  ((r.reminder ? 1 : 0) + (r.alerts?.length || 0)) +
                  " 个提醒"
                : "设置时间后添加提醒"}
            </span>
          </div>
          <Alarms r={r} />
          <div className="line">
            {["今天", "明天", "下周"].map((v, i) => (
              <button
                key={v}
                onClick={() => patch({ date: shift(today, [0, 1, 7][i]) })}
              >
                {v}
              </button>
            ))}
            <button
              onClick={() =>
                patch({ date: "", time: "", end: "", repeat: "", reminder: "" })
              }
            >
              清除
            </button>
            <button className="blue" onClick={() => toggle(false)}>
              完成
            </button>
          </div>
        </div>
      )}
      <div className="editbody">
        <div className="editname">
          {r.isNote ? (
            <NotebookPen className="blue" />
          ) : (
            <Tick
              done={r.done}
              level={r.priority}
              disabled={readOnly}
              onClick={() => patch({ done: !r.done })}
            />
          )}
          <textarea
            rows={1}
            aria-label="任务标题"
            className={r.done ? "strike" : ""}
            value={r.title}
            readOnly={readOnly}
            placeholder="任务标题"
            onChange={(e) =>
              patch({ title: e.target.value.replaceAll("\n", "") })
            }
            onBlur={() => {
              if (!r.title.trim()) patch({ title: "未命名任务" });
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.nativeEvent.isComposing)
                e.currentTarget.blur();
            }}
          />
        </div>
        <textarea
          className="note"
          aria-label="备注"
          readOnly={readOnly}
          value={r.note || ""}
          placeholder={r.isNote ? "开始写笔记" : "添加备注"}
          onChange={(e) => patch({ note: e.target.value })}
        />
        {!r.isNote && steps.length > 0 && (
          <div className="progress">
            <span
              style={{
                width:
                  (100 * steps.filter((s) => s.done).length) / steps.length +
                  "%",
              }}
            />
          </div>
        )}
        {!r.isNote &&
          steps.map((s) => {
            const update = (p: Partial<typeof s>) =>
              patch({
                steps: steps.map((v) => (v.id === s.id ? { ...v, ...p } : v)),
              });
            return (
              <div className="step" key={s.id}>
                <Tick
                  done={s.done}
                  disabled={readOnly}
                  title="完成检查项"
                  onClick={() => update({ done: !s.done })}
                />
                <input
                  className={s.done ? "strike" : ""}
                  aria-label="检查项"
                  readOnly={readOnly}
                  value={s.title}
                  onChange={(e) => update({ title: e.target.value })}
                />
                {!readOnly && (
                  <>
                    <button
                      title="检查事项提醒"
                      className={s.alert ? "blue" : "icon"}
                      onClick={() => alertFor(alertId === s.id ? "" : s.id)}
                    >
                      <Bell size={14} />
                    </button>
                    {alertId === s.id && (
                      <input
                        type="datetime-local"
                        aria-label="检查事项提醒时间"
                        value={s.alert || ""}
                        onChange={(e) => update({ alert: e.target.value })}
                      />
                    )}
                  </>
                )}
                {!readOnly && (
                  <button
                    className="icon"
                    title="删除检查项"
                    onClick={() =>
                      patch({ steps: steps.filter((v) => v.id !== s.id) })
                    }
                  >
                    <X size={15} />
                  </button>
                )}
              </div>
            );
          })}
        {!readOnly && !r.isNote && (
          <form
            className="step addsub"
            onSubmit={(e) => {
              e.preventDefault();
              if (sub.trim()) {
                patch({
                  steps: [
                    ...steps,
                    { id: uid(), title: sub.trim(), done: false },
                  ],
                });
                setSub("");
              }
            }}
          >
            <button
              title="提交检查项"
              onClick={(e) => {
                if (!sub)
                  e.currentTarget.parentElement
                    ?.querySelector("input")
                    ?.focus();
              }}
            >
              <Plus />
            </button>
            <input
              placeholder="添加检查项"
              value={sub}
              onChange={(e) => setSub(e.target.value)}
            />
          </form>
        )}
        {!r.trash && <Extras r={r} open={open} />}
      </div>
      <footer>
        {locked ? (
          <span>共享协作 · 只读</span>
        ) : r.trash ? (
          <button
            className="blue"
            onClick={() => {
              patch({ trash: false });
              close();
            }}
          >
            <Undo2 />
            恢复任务
          </button>
        ) : r.list?.startsWith("team:") ? (
          <span>{list?.title}</span>
        ) : (
          <Pick
            label="移动到清单"
            value={list?.id || "inbox"}
            options={[
              ["inbox", "收集箱"],
              ...lists
                .filter((l) => !l.id.startsWith("team:"))
                .map((l) => [l.id, l.title]),
            ]}
            onChange={(list) => patch({ list })}
          >
            {list ? <Hash color={list.color} /> : <Inbox />}
            <span>{list?.title || "收集箱"}</span>
            <ChevronDown size={14} />
          </Pick>
        )}
        <button
          title={r.trash ? "永久删除" : "移入垃圾桶"}
          className="icon delete"
          disabled={locked}
          onClick={del}
        >
          <Trash2 />
        </button>
      </footer>
    </aside>
  );
}
