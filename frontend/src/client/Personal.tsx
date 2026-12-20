import { TimeField } from "./TimeField";
import { useState } from "react";
import {
  ArrowRight,
  CalendarHeart,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Flame,
  Pencil,
  Plus,
  Trash2,
} from "lucide-react";
import { get, save, edit } from "./store";
import {
  type Item,
  make,
  remove,
  day,
  shift,
  pretty,
  labels,
  uid,
} from "./model";
import { anniversaryDate, gap, tags } from "./rules";
import { Empty, Group } from "./Views";
import { Dialog } from "./Dialogs";

type Props = {
  page: string;
  lists: Item[];
  today: string;
  open: (id: string) => void;
  selected: string;
};
const pages: Record<string, string> = {
  habit: "习惯",
  anniversary: "纪念日",
  filter: "过滤器",
  template: "模板",
};
export function Personal({ page, lists, today, open, selected }: Props) {
  const all = get().items.filter((r) => !r.deleted && !r.trash);
  const items = all.filter((r) => r.kind === page);
  const [draft, set] = useState<Item | null>(null),
    [period, move] = useState(0),
    [id, select] = useState("");
  const label = pages[page];
  const days = Array.from({ length: 7 }, (_, i) =>
    shift(today, i - 6 + period * 7),
  );
  const patch = (v: Partial<Item>) => set((d) => (d ? { ...d, ...v } : null));
  function drop(r: Item) {
    if (confirm("删除" + label + "「" + r.title + "」？"))
      save(get().items.map((t) => (t.id === r.id ? remove(t) : t)));
  }
  function useTemplate(r: Item) {
    const t = make("task", r.title, {
      note: r.note,
      tag: r.tag,
      priority: r.priority,
      list: r.list || "inbox",
      date: today,
      steps: r.steps?.map((s) => ({ id: uid(), title: s.title, done: false })),
    });
    save([t, ...get().items]);
    open(t.id);
  }
  const filter = items.find((r) => r.id === id) || items[0];
  const matches =
    filter && page === "filter"
      ? all.filter(
          (t) =>
            t.kind === "task" &&
            !t.isNote &&
            (!filter.list || t.list === filter.list) &&
            (!filter.priority || t.priority === filter.priority) &&
            (!filter.note ||
              (t.title + " " + (t.note || ""))
                .toLowerCase()
                .includes(filter.note.toLowerCase())) &&
            tags(filter.tag).every((k) => tags(t.tag).includes(k)) &&
            (!filter.stage ||
              (filter.stage === "today" && t.date === today) ||
              (filter.stage === "week" &&
                t.date &&
                t.date >= today &&
                t.date < shift(today, 7)) ||
              (filter.stage === "late" &&
                t.date &&
                t.date < today &&
                !t.done) ||
              (filter.stage === "undated" && !t.date)) &&
            (!filter.repeat || !!t.done === (filter.repeat === "done")),
        )
      : [];
  return (
    <div className="personal">
      <div className="proline">
        <span>
          {page === "habit"
            ? "本周打卡 · " + days[0].slice(5) + " 至 " + days[6].slice(5)
            : items.length + " 个" + label}
        </span>
        <div className="grow" />
        {page === "habit" && (
          <>
            <button
              className="icon"
              title="前七天"
              onClick={() => move(period - 1)}
            >
              <ChevronLeft />
            </button>
            <button disabled={!period} onClick={() => move(0)}>
              今天
            </button>
            <button
              disabled={!period}
              className="icon"
              title="后七天"
              onClick={() => move(period + 1)}
            >
              <ChevronRight />
            </button>
          </>
        )}
        <button
          className="primary"
          onClick={() =>
            set(
              make(page as Item["kind"], "", {
                date: page === "anniversary" ? today : "",
                yearly: page === "anniversary",
              }),
            )
          }
        >
          <Plus size={16} />
          新建{label}
        </button>
      </div>
      {!items.length && <Empty text={"暂无" + label} />}
      <div className={page === "filter" ? "filters" : ""}>
        {items.map((r) => {
          const checked = new Set(r.days || []);
          let run = 0;
          if (page === "habit") {
            let d = checked.has(today) ? today : shift(today, -1);
            while (checked.has(d)) {
              run++;
              d = shift(d, -1);
            }
          }
          const target = anniversaryDate(r, today);
          const n = gap(today, target);
          return (
            <article
              className={
                "record " + (page === "filter" && r === filter ? "chosen" : "")
              }
              key={r.id}
            >
              <div className="proline">
                {page === "habit" ? (
                  <Flame className="blue" />
                ) : page === "anniversary" ? (
                  <CalendarHeart className="blue" />
                ) : null}
                {page === "filter" ? (
                  <button onClick={() => select(r.id)}>{r.title}</button>
                ) : (
                  <b>{r.title}</b>
                )}
                <div className="grow" />
                {page === "habit" && (
                  <small>
                    连续 {run} 天 · 累计 {checked.size} 天
                  </small>
                )}
                {page === "anniversary" && (
                  <strong>
                    {n === 0
                      ? "就是今天"
                      : (n > 0 ? "还有 " : "已过 ") + Math.abs(n) + " 天"}
                  </strong>
                )}
                {page === "template" && (
                  <button className="blue" onClick={() => useTemplate(r)}>
                    <Copy size={15} />
                    使用模板
                  </button>
                )}
                <button
                  className="icon"
                  title={"编辑" + label}
                  onClick={() => set(r)}
                >
                  <Pencil size={15} />
                </button>
                <button
                  className="icon"
                  title={"删除" + label}
                  onClick={() => drop(r)}
                >
                  <Trash2 size={16} />
                </button>
              </div>
              {page === "habit" && (
                <div className="habitdays">
                  {days.map((d) => (
                    <button
                      key={d}
                      aria-label={r.title + " " + d}
                      aria-pressed={checked.has(d)}
                      onClick={() => {
                        checked.has(d) ? checked.delete(d) : checked.add(d);
                        edit(r.id, { days: [...checked].sort() });
                      }}
                    >
                      <small>
                        {d === today ? "今天" : pretty(d).slice(-2)}
                      </small>
                      <span>
                        {checked.has(d) ? (
                          <Check size={16} />
                        ) : (
                          day(d).getDate()
                        )}
                      </span>
                    </button>
                  ))}
                </div>
              )}
              {page === "anniversary" && (
                <p>
                  {r.date}　{r.yearly ? "每年 · 下次 " + target : "单次"}{" "}
                  {r.time}
                </p>
              )}
              {page === "template" && (
                <p>
                  {r.note} {r.steps?.map((s) => s.title).join(" · ")}
                </p>
              )}
            </article>
          );
        })}
      </div>
      {page === "filter" && filter && (
        <>
          {!matches.length ? (
            <Empty text="没有匹配的任务" />
          ) : (
            <Group
              title={filter.title}
              rows={matches}
              lists={lists}
              today={today}
              selected={selected}
              open={open}
            />
          )}
        </>
      )}
      {draft && (
        <Dialog close={() => set(null)}>
          <form
            className="proform"
            onSubmit={(e) => {
              e.preventDefault();
              if (!draft.title.trim()) return;
              const data = get().items;
              if (data.some((r) => r.id === draft.id)) {
                const { history: _, ...fields } = draft;
                edit(draft.id, fields);
              } else save([draft, ...data]);
              select(draft.id);
              set(null);
            }}
          >
            <h2>{label}</h2>
            <input
              required
              placeholder={label + "名称"}
              autoFocus
              value={draft.title}
              onChange={(e) => patch({ title: e.target.value })}
            />
            {page === "anniversary" && (
              <>
                <input
                  type="date"
                  aria-label="纪念日日期"
                  required
                  value={draft.date}
                  onChange={(e) => patch({ date: e.target.value })}
                />
                <label>
                  <input
                    type="checkbox"
                    checked={!!draft.yearly}
                    onChange={(e) => patch({ yearly: e.target.checked })}
                  />
                  每年重复
                </label>
              </>
            )}
            {["anniversary", "habit"].includes(page) ? (
              <div className="reminderLine">
                <span>提醒时间</span>
                <TimeField
                  label="提醒时间"
                  placeholder="不提醒"
                  value={draft.time}
                  onChange={(time) =>
                    patch({ time, reminder: time ? "0" : "" })
                  }
                />
              </div>
            ) : (
              <>
                <input
                  placeholder={page === "filter" ? "标题或备注包含" : "备注"}
                  value={draft.note || ""}
                  onChange={(e) => patch({ note: e.target.value })}
                />
                <input
                  placeholder="标签（空格分隔）"
                  value={draft.tag || ""}
                  onChange={(e) => patch({ tag: e.target.value })}
                />
                <select
                  aria-label="清单范围"
                  value={draft.list || ""}
                  onChange={(e) => patch({ list: e.target.value })}
                >
                  <option value="">
                    {page === "filter" ? "全部清单" : "收集箱"}
                  </option>
                  {page === "filter" && <option value="inbox">收集箱</option>}
                  {lists
                    .filter(
                      (l) => page === "filter" || !l.id.startsWith("team:"),
                    )
                    .map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.title}
                      </option>
                    ))}
                </select>
                <select
                  aria-label="优先级范围"
                  value={draft.priority || 0}
                  onChange={(e) => patch({ priority: +e.target.value })}
                >
                  {labels.map((l, i) => (
                    <option key={i} value={i}>
                      {!i && page === "filter" ? "所有优先级" : l}
                    </option>
                  ))}
                </select>
                {page === "filter" ? (
                  <>
                    <select
                      aria-label="日期范围"
                      value={draft.stage || ""}
                      onChange={(e) => patch({ stage: e.target.value })}
                    >
                      <option value="">全部日期</option>
                      <option value="today">今天</option>
                      <option value="week">最近 7 天</option>
                      <option value="late">过期</option>
                      <option value="undated">无日期</option>
                    </select>
                    <select
                      aria-label="完成情况"
                      value={draft.repeat || ""}
                      onChange={(e) => patch({ repeat: e.target.value })}
                    >
                      <option value="">全部状态</option>
                      <option value="todo">待办</option>
                      <option value="done">已完成</option>
                    </select>
                  </>
                ) : (
                  <textarea
                    placeholder="检查项，每行一条"
                    defaultValue={draft.steps?.map((s) => s.title).join("\n")}
                    onChange={(e) =>
                      patch({
                        steps: e.target.value
                          .split("\n")
                          .filter(Boolean)
                          .map((title) => ({ title, id: uid(), done: false })),
                      })
                    }
                  />
                )}
              </>
            )}
            <button className="primary">
              保存{label}
              <ArrowRight size={15} />
            </button>
          </form>
        </Dialog>
      )}
    </div>
  );
}
