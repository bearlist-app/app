import { useState } from "react";
import {
  CalendarDays,
  CheckCheck,
  ChevronDown,
  NotebookText,
  Clock3,
  Flag,
  Hash,
  Inbox,
  ListChecks,
  Plus,
  CornerDownLeft,
} from "lucide-react";
import { parseQuick, repeatNames, tags } from "./rules";
import { labels, pretty, make, type Item } from "./model";
import { get, edit, save } from "./store";
import { Tick, FlagPick } from "./Editor";
import { VoiceQuick } from "./VoiceQuick";
export function Quick({
  configureAI,
  note = false,
  today,
  list,
  open,
}: {
  configureAI: () => void;
  note?: boolean;
  today: string;
  list: string;
  open: (id: string) => void;
}) {
  const [title, setTitle] = useState(""),
    [priority, setPriority] = useState(0),
    [date, setDate] = useState("");
  return (
    <form
      className="quick"
      onSubmit={(e) => {
        e.preventDefault();
        if (!title.trim()) {
          document.getElementById("quick")?.focus();
          return;
        }
        const parsed = note
          ? { title: title.trim() }
          : parseQuick(title, date, priority);
        const item = make("task", parsed.title, {
          ...parsed,
          list,
          isNote: note,
        });
        save([item, ...get().items]);
        setTitle("");
        setPriority(0);
        setDate("");
        open(item.id);
      }}
    >
      <button className="blue" title="添加任务">
        <Plus size={21} />
      </button>
      <input
        id="quick"
        placeholder={note ? "添加笔记" : "添加任务"}
        title="试试 明天下午3点 开会 #工作 !!!"
        value={title}
        onChange={(e) => setTitle(e.target.value)}
      />
      {!note && (
        <>
          {get().member.allowed.assistant && (
            <VoiceQuick
              title={title}
              date={date}
              priority={priority}
              list={list}
              configure={configureAI}
              restore={setTitle}
              reset={() => {
                setTitle("");
                setPriority(0);
                setDate("");
              }}
            />
          )}
          <label className="pick" title="安排日期">
            {date && date !== today && pretty(date).split(" ")[0]}
            <CalendarDays />
            <input
              type="date"
              aria-label="安排日期"
              value={date || today}
              onChange={(e) => setDate(e.target.value)}
            />
          </label>
          <FlagPick value={priority} set={setPriority} />
        </>
      )}
      {title.trim() && (
        <button className="blue" title="保存任务">
          <CornerDownLeft />
        </button>
      )}
    </form>
  );
}
type ViewProps = {
  rows: Item[];
  today: string;
  lists: Item[];
  selected: string;
  open: (id: string) => void;
};
export function Group({
  title,
  rows,
  today,
  lists,
  selected,
  open,
  red = false,
  showToday = false,
}: { title: string; red?: boolean; showToday?: boolean } & ViewProps) {
  const [collapsed, set] = useState(false);
  const [limit, more] = useState(150);
  if (!rows.length) return null;
  return (
    <section className="group">
      <button
        className={"groupTitle " + (red ? "danger" : "")}
        onClick={() => set(!collapsed)}
      >
        <ChevronDown
          size={16}
          style={{ transform: collapsed ? "rotate(-90deg)" : "" }}
        />
        {title}
        <small>{rows.length}</small>
      </button>
      {!collapsed &&
        rows.slice(0, limit).map((r) => {
          const list = lists.find((l) => l.id === r.list);
          const remark = !r.isNote && r.note?.trim();
          const date =
            r.date === today && showToday
              ? "今天"
              : r.date && r.date !== today
                ? pretty(r.date).split(" ")[0]
                : "";
          const until =
            r.endDate && r.endDate !== r.date
              ? pretty(r.endDate).split(" ")[0]
              : "";
          const clock = [
            until && !date ? "今天" : date,
            r.time,
            until || r.end ? "–" : "",
            until,
            r.end,
          ]
            .filter(Boolean)
            .join(" ");
          return (
            <div
              key={r.id}
              className={"task " + (selected === r.id ? "selected" : "")}
              onClick={() => open(r.id)}
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.target === e.currentTarget && e.key === "Enter")
                  open(r.id);
              }}
            >
              {r.isNote ? (
                <NotebookText size={17} color="var(--blue)" />
              ) : (
                <Tick
                  disabled={r.trash}
                  done={r.done}
                  onClick={() => edit(r.id, { done: !r.done })}
                />
              )}
              <div className="copy">
                <div className="taskSummary">
                  <span
                    className={r.done ? "taskTitle strike" : "taskTitle"}
                    title={r.title}
                  >
                    {r.title || "未命名任务"}
                  </span>
                  {remark && (
                    <span className="taskRemark" title={r.note}>
                      {remark.replace(/[\r\n]+/g, "　")}
                    </span>
                  )}
                </div>
                {clock ||
                r.steps?.length ||
                r.tag ||
                r.repeat ||
                r.isNote ||
                r.files?.length ? (
                  <div className="meta">
                    {clock && (
                      <span
                        className={
                          r.date && (r.endDate || r.date) < today && !r.done
                            ? "danger"
                            : ""
                        }
                      >
                        <Clock3 />
                        {clock}
                      </span>
                    )}
                    {!!r.steps?.length && (
                      <span>
                        <ListChecks />
                        {r.steps.filter((s) => s.done).length}/{r.steps.length}
                      </span>
                    )}
                    {r.repeat && <span>{repeatNames[r.repeat]}</span>}
                    {tags(r.tag).map((t) => (
                      <span key={t} className={"badge b" + (r.list || "")}>
                        {t}
                      </span>
                    ))}
                    {r.isNote && (
                      <span className="notePreview">
                        {r.note?.slice(0, 50) || "笔记"}
                      </span>
                    )}
                    {!!r.files?.length && <span>{r.files.length} 个附件</span>}
                  </div>
                ) : null}
              </div>
              {!r.isNote && (
                <label
                  className="rowPriority"
                  data-level={r.priority || 0}
                  title={labels[r.priority || 0]}
                  onClick={(e) => e.stopPropagation()}
                >
                  <Flag size={16} fill={r.priority ? "currentColor" : "none"} />
                  <select
                    disabled={r.trash}
                    aria-label={r.title + "的优先级"}
                    value={r.priority || 0}
                    onChange={(e) =>
                      edit(r.id, { priority: Number(e.target.value) })
                    }
                  >
                    {labels.map((text, index) => (
                      <option key={text} value={index}>
                        {text}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <span className="from">
                {list ? <Hash color={list.color} /> : <Inbox />}
                <span>{list?.title || "收集箱"}</span>
              </span>
            </div>
          );
        })}
      {!collapsed && rows.length > limit && (
        <button className="blue" onClick={() => more(limit + 150)}>
          加载更多（剩余 {rows.length - limit} 项）
        </button>
      )}
    </section>
  );
}
export function Empty({ text }: { text: string }) {
  return (
    <div className="empty">
      <CheckCheck size={34} />
      {text}
    </div>
  );
}
