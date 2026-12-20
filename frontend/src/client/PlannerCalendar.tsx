import {
  type CSSProperties,
  type ReactNode,
  type MouseEvent,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { ChevronDown, ChevronLeft, ChevronRight, Inbox } from "lucide-react";
import { day, pretty, shift, type Item } from "./model";
import { extraSchedule } from "./extraSchedule";

import {
  Add,
  clock,
  compare,
  dayAt,
  daysBetween,
  drag,
  drop,
  finish,
  jumpMonth,
  minutes,
  moveTo,
  period,
  range,
  Segments,
  shortDate,
  tone,
  type Plan,
} from "./PlannerShared";

export type Schedule = {
  plan: Plan;
  days: string[];
  date: string;
  choose: (s: string) => void;
  viewDay: (s: string) => void;
};
export const grid = (n: number) => ({ "--cols": n }) as CSSProperties;
export const weekday = (s: string) => "周" + "日一二三四五六"[day(s).getDay()];
const spans = (r: Item, a: string, b: string) =>
  !!r.date && r.date <= b && finish(r) >= a;

export function CalendarPlan({
  plan,
  filter,
}: {
  plan: Plan;
  filter: ReactNode;
}) {
  const extra = extraSchedule(plan.page);
  const [mode, setMode] = useState(() =>
    extra ? extra.initial : window.innerWidth < 600 ? "日" : "周",
  );
  const [date, chooseDate] = useState(plan.today);
  const [showInbox, toggle] = useState(false);
  const [time, setTime] = useState("");
  const choose = (d: string, t = "") => {
    chooseDate(d);
    setTime(t);
  };
  const viewDay = (s: string) => {
    choose(s);
    setMode("日");
  };
  const month = mode === "月";
  const first = month ? date.slice(0, 7) + "-01" : date;
  const start =
    mode === "日" || extra
      ? first
      : shift(first, -((day(first).getDay() + 6) % 7));
  const count = extra
    ? Number.parseInt(mode)
    : month
      ? Math.ceil(daysBetween(start, jumpMonth(first, 1)) / 7) * 7
      : mode === "周"
        ? 7
        : 1;
  const days = range(start, count);
  const last = days[count - 1];
  const move = (delta: number) =>
    choose(month ? jumpMonth(date, delta) : shift(date, delta * count));
  const rows = plan.rows.filter((r) => spans(r, start, last)).sort(compare);
  const waiting = plan.rows.filter((r) => !r.date && !r.done);
  const schedule = { plan: { ...plan, rows }, date, choose, viewDay, days };
  const caption =
    day(date).getFullYear() + "年" + (day(date).getMonth() + 1) + "月";
  const label = extra
    ? shortDate(start) + " – " + shortDate(last)
    : mode === "日"
      ? pretty(date)
      : caption;
  const step = extra ? "段" : mode === "日" ? "天" : month ? "个月" : "周";
  return (
    <>
      <div className="pl-bar">
        <div className="pl-dates">
          <button title={"上一" + step} onClick={() => move(-1)}>
            <ChevronLeft size={16} />
          </button>
          <label className="pick">
            {label}
            <ChevronDown size={15} />
            <input
              type="date"
              aria-label="跳转日期"
              value={date}
              onChange={(e) => {
                if (e.target.value) choose(e.target.value);
              }}
            />
          </label>
          <button title={"下一" + step} onClick={() => move(1)}>
            <ChevronRight size={16} />
          </button>
          <button className="blue" onClick={() => choose(plan.today)}>
            今天
          </button>
        </div>
        <div className="grow" />
        {filter}
        <Segments
          value={mode}
          options={extra ? extra.modes : ["日", "周", "月"]}
          set={(v) => {
            setMode(v);
            setTime("");
          }}
        />
      </div>
      <div className="pl-create">
        <Add
          key="schedule"
          quick
          plan={plan}
          placeholder={"添加任务 · " + pretty(date) + " " + time}
          fields={{ date, time }}
        />
        {!!waiting.length && (
          <button aria-expanded={showInbox} onClick={() => toggle(!showInbox)}>
            <Inbox size={15} />
            待排期 {waiting.length}
          </button>
        )}
      </div>
      {showInbox && !!waiting.length && (
        <div className="pl-inbox">
          {waiting.map((r) => (
            <Event key={r.id} plan={plan} row={r} />
          ))}
        </div>
      )}
      {extra ? (
        <extra.View {...schedule} />
      ) : month ? (
        <Month {...schedule} />
      ) : (
        <Hours
          {...schedule}
          setTime={(t) => {
            setTime(t);
            document.getElementById("quick")?.focus();
          }}
        />
      )}
    </>
  );
}

export function Event({
  plan,
  row: r,
  style,
  extra = "",
  prefix = "",
  resize = false,
}: {
  plan: Plan;
  row: Item;
  style?: CSSProperties;
  extra?: string;
  prefix?: string;
  resize?: boolean;
}) {
  const title = r.title || "未命名任务";
  const list = plan.folder(r);
  return (
    <button
      className={
        "pl-event " +
        extra +
        (r.done ? " pl-completed" : "") +
        (plan.selected === r.id ? " pl-chosen" : "")
      }
      title={[title, period(r), list.title].filter(Boolean).join(" · ")}
      onClick={(e) => {
        e.stopPropagation();
        plan.open(r.id);
      }}
      {...drag(r)}
      style={{ ...tone(list.color), ...style }}
    >
      {prefix && <span>{prefix}</span>}
      <span>{title}</span>
      {resize && (
        <i className="pl-handle" {...drag(r, "end")} title="拖动调整结束时间" />
      )}
    </button>
  );
}

function DayHead({ s, schedule }: { s: string; schedule: Schedule }) {
  return (
    <button
      className={
        "pl-dayhead" +
        (schedule.plan.today === s ? " pl-today" : "") +
        (schedule.date === s ? " pl-picked" : "")
      }
      title={s}
      onClick={() => schedule.viewDay(s)}
      {...drop((r, _, handle) =>
        handle === "end" ? resizeDay(r, s) : moveTo(r, s),
      )}
    >
      <span>{weekday(s)}</span>
      <span>
        {day(s).getMonth() + 1} 月 <b>{day(s).getDate()}</b> 日
      </span>
    </button>
  );
}

function Month(schedule: Schedule) {
  const { days, date, choose, plan, viewDay } = schedule;
  return (
    <div className="pl-month">
      {days.slice(0, 7).map((s) => (
        <small key={s}>{weekday(s)}</small>
      ))}
      {days.map((s) => {
        const tasks = plan.rows.filter((r) => spans(r, s, s));
        return (
          <div
            key={s}
            className={
              (s === date ? "pl-picked " : "") +
              (s === plan.today ? "pl-today " : "") +
              (date.slice(0, 7) !== s.slice(0, 7) ? "pl-faded" : "")
            }
            onClick={() => choose(s)}
            onDoubleClick={() => viewDay(s)}
            {...drop((r) => moveTo(r, s))}
          >
            <button title={s} aria-label={s} onClick={() => choose(s)}>
              <b>{day(s).getDate()}</b>
            </button>
            {tasks.slice(0, 3).map((r) => (
              <Event
                key={r.id}
                plan={plan}
                row={r}
                prefix={r.date !== s ? "续" : r.time}
              />
            ))}
            {tasks.length > 3 && (
              <button
                className="pl-more"
                onClick={(e) => {
                  e.stopPropagation();
                  viewDay(s);
                }}
              >
                +{tasks.length - 3} 项
              </button>
            )}
          </div>
        );
      })}
    </div>
  );
}

export function extent(r: Item, days: string[]) {
  const first = days[0],
    last = days[days.length - 1];
  const start = r.date! < first ? 0 : daysBetween(first, r.date!);
  const end =
    finish(r) > last ? days.length - 1 : daysBetween(first, finish(r));
  return { start, end, gridColumn: start + 1 + " / " + (end + 2) };
}
export function resizeDay(r: Item, date: string) {
  if (!r.date || date < r.date) return;
  if (date === r.date && r.time && r.end && r.end <= r.time) return;
  return { endDate: date === r.date ? "" : date };
}
const hours = Array.from({ length: 24 }, (_, i) => i);
const perHour = 64;
const snap = (e: MouseEvent) => {
  const box = e.currentTarget.getBoundingClientRect();
  return Math.max(
    0,
    Math.min(1425, Math.floor(((e.clientY - box.top) / box.height) * 96) * 15),
  );
};

function timeSlots(rows: Item[], date: string) {
  const events = rows
    .map((r) => {
      const start = r.date === date ? minutes(r.time!) : 0;
      const end =
        finish(r) !== date
          ? 1440
          : r.end
            ? minutes(r.end)
            : finish(r) !== r.date
              ? 1440
              : Math.min(1440, start + 60);
      return { r, start, end, lane: 0, count: 1 };
    })
    .filter((t) => t.end > t.start)
    .sort((a, b) => a.start - b.start || b.end - a.end);
  // Overlapping intervals share columns until the entire cluster ends.
  let clusterStart = 0,
    clusterEnd = -1;
  let lanes: number[] = [];
  function close(i: number) {
    for (let j = clusterStart; j < i; j++) events[j].count = lanes.length;
    lanes = [];
    clusterStart = i;
  }
  events.forEach((t, i) => {
    if (t.start >= clusterEnd) close(i);
    const free = lanes.findIndex((end) => end <= t.start);
    t.lane = free < 0 ? lanes.length : free;
    lanes[t.lane] = Math.max(t.start + 21, t.end);
    clusterEnd = Math.max(clusterEnd, lanes[t.lane]);
  });
  close(events.length);
  return events;
}

function Hours({
  setTime,
  ...schedule
}: Schedule & { setTime: (s: string) => void }) {
  const { days, plan, choose } = schedule;
  const viewport = useRef<HTMLDivElement>(null);
  const [slot, setSlot] = useState("");
  const all = plan.rows.filter((r) => !r.time);
  const timed = days.map((s) =>
    timeSlots(
      plan.rows.filter((r) => r.time && spans(r, s, s)),
      s,
    ),
  );
  const start = days[0];
  useLayoutEffect(() => {
    const box = viewport.current;
    if (!box) return;
    const column = box.querySelector<HTMLElement>(".pl-dayhead.pl-picked");
    if (column)
      box.scrollLeft =
        column.offsetLeft - (box.clientWidth - column.clientWidth) / 2;
    // A shift spilling into midnight should not move the entire week to 00:00.
    const timedStarts = timed
      .flat()
      .filter((t) => t.start > 0 || t.r.time === "00:00");
    const daytime = timedStarts.filter((t) => t.start >= 360);
    const visible = daytime.length ? daytime : timedStarts;
    const earliest = visible.length
      ? Math.min(...visible.map((t) => t.start - 30))
      : 8 * 60;
    const target = earliest < 8 * 60 || earliest > 16 * 60 ? earliest : 8 * 60;
    box.scrollTop = (Math.max(0, target) * perHour) / 60;
  }, [start, days.length]);
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 30000);
    return () => clearInterval(id);
  }, []);
  const current = (now.getHours() + now.getMinutes() / 60) * perHour;
  return (
    <div className="pl-sheet" ref={viewport}>
      <div
        className="pl-hours"
        style={{ ...grid(days.length), minWidth: days.length * 112 + 56 }}
      >
        <div className="pl-hourhead">
          <div className="pl-headers">
            <div />
            {days.map((s) => (
              <DayHead s={s} schedule={schedule} key={s} />
            ))}
          </div>
          <div className="pl-all">
            <small>全天</small>
            <div
              className="pl-events"
              {...drop((r, e, handle) => {
                if (handle === "end") return resizeDay(r, dayAt(e, days));
                if (
                  (r.alerts?.length || r.reminder || r.persistent) &&
                  !window.confirm("改为全天任务将清除定时提醒，继续吗？")
                )
                  return;
                return moveTo(r, dayAt(e, days), "all");
              })}
              onClick={(e) => choose(dayAt(e, days))}
            >
              {all.map((r) => (
                <Event
                  key={r.id}
                  plan={plan}
                  row={r}
                  style={{ gridColumn: extent(r, days).gridColumn }}
                  resize={finish(r) <= days[days.length - 1]}
                />
              ))}
            </div>
          </div>
        </div>
        <div
          className="pl-axes"
          style={{ "--hour": perHour + "px" } as CSSProperties}
        >
          <div>
            {hours.map((n) => (
              <small key={n}>{clock(n * 60)}</small>
            ))}
          </div>
          {days.map((s, i) => (
            <div
              key={s}
              className="pl-column"
              {...drop((r, e, handle) => {
                if (handle !== "end") return moveTo(r, s, snap(e));
                const end = Math.min(1440, snap(e) + 15);
                if (
                  !r.date ||
                  !r.time ||
                  s < r.date ||
                  (s === r.date && end <= minutes(r.time))
                )
                  return;
                const d = end === 1440 ? shift(s, 1) : s;
                return {
                  endDate: r.date === d ? "" : d,
                  end: clock(end % 1440),
                };
              })}
              onDragOverCapture={(e) => setSlot(s + " " + clock(snap(e)))}
              onDragLeaveCapture={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node | null))
                  setSlot("");
              }}
              onDropCapture={() => setSlot("")}
              onClick={(e) => {
                choose(s);
                setTime(clock(snap(e)));
              }}
            >
              {hours.map((n) => (
                <button
                  key={n}
                  aria-label={s + " " + clock(n * 60)}
                  title={"安排到 " + s + " " + clock(n * 60)}
                  onClick={(e) => {
                    if (!e.detail) {
                      e.stopPropagation();
                      choose(s);
                      setTime(clock(n * 60));
                    }
                  }}
                />
              ))}
              {timed[i].map(({ r, start, end, lane, count }) => (
                <Event
                  key={r.id}
                  plan={plan}
                  row={r}
                  resize={
                    finish(r) === s ||
                    (end === 1440 &&
                      r.end === "00:00" &&
                      shift(s, 1) === finish(r))
                  }
                  extra={"pl-block" + (end - start < 40 ? " pl-short" : "")}
                  prefix={
                    clock(start) +
                    (r.end || finish(r) !== r.date ? " – " + clock(end) : "")
                  }
                  style={{
                    top: (start * perHour) / 60,
                    height: Math.max(20, ((end - start) * perHour) / 60 - 2),
                    left: (100 * lane) / count + "%",
                    width: "calc(" + 100 / count + "% - 5px)",
                  }}
                />
              ))}
              {slot.startsWith(s) && (
                <span
                  className="pl-guide"
                  style={{ top: (minutes(slot.slice(-5)) * perHour) / 60 }}
                >
                  {slot.slice(-5)}
                </span>
              )}
              {plan.today === s && (
                <i className="pl-now" style={{ top: current }} />
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
