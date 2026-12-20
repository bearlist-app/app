import { useReport } from "./PlannerReport";
import { type ReactNode, useState } from "react";
import { dateKey, shift, type Item } from "./model";
import {
  daysBetween,
  finish,
  range,
  Segments,
  shortDate,
  tone,
  type Plan,
} from "./PlannerShared";

export function Statistics({
  plan,
  filter,
}: {
  plan: Plan;
  filter: ReactNode;
}) {
  const [windowSize, choose] = useState("近 7 天");
  const [detail, select] = useState("");
  const days = windowSize === "近 7 天" ? 7 : 30;
  const start = shift(plan.today, 1 - days);
  const folders: Item[] = [];
  const index = new Map<string, number>();
  const tasks = plan.rows.map((r) => {
    const list = plan.folder(r);
    if (!index.has(list.id)) {
      index.set(list.id, folders.length);
      folders.push(list);
    }
    return {
      group: index.get(list.id),
      created: daysBetween(start, dateKey(new Date(r.created))),
      completed: r.done
        ? daysBetween(start, dateKey(new Date(r.completedAt || r.updated)))
        : undefined,
      estimated: !!r.done && !r.completedAt,
      late: !!r.date && finish(r) < plan.today,
    };
  });
  const { result, notice } = useReport<{
    Created: number;
    Done: number;
    Overdue: number;
    Estimated: number;
    PeriodDone: number;
    Activity: (number[] | null)[];
    Groups: { Group: number; Done: number; Total: number }[];
  }>({ feature: "stats", days, tasks });
  if (!result) return notice;
  const {
    Created: created,
    Done: done,
    Overdue: overdue,
    Estimated: estimated,
    PeriodDone: periodDone,
  } = result;
  const activity = new Map(
    range(start, days).map(
      (d, i) =>
        [d, (result.Activity[i] ?? []).map((row) => plan.rows[row])] as const,
    ),
  );
  const groups = result.Groups.map((g) => ({
    list: folders[g.Group],
    done: g.Done,
    total: g.Total,
  }));
  const data = Array.from(activity);
  const max = Math.max(...data.map(([, tasks]) => tasks.length), 1);
  const total = plan.rows.length;
  const percent = (count: number, all: number) =>
    Math.round((count / Math.max(1, all)) * 100) + "%";
  return (
    <>
      <div className="pl-bar">
        <Segments
          options={["近 7 天", "近 30 天"]}
          value={windowSize}
          set={(v) => {
            choose(v);
            select("");
          }}
        />
        <div className="grow" />
        {filter}
      </div>
      <div className="pl-kpis">
        {[
          ["期间完成", periodDone],
          ["期间新增", created],
          ["当前待办", total - done],
          ["当前过期", overdue],
        ].map(([text, n]) => (
          <div key={text}>
            <small>{text}</small>
            <b className={text === "当前过期" && overdue ? "danger" : ""}>
              {n}
            </b>
          </div>
        ))}
      </div>
      <div className="pl-stat-title">
        <b>每日完成</b>
        <small>
          {start} 至 {plan.today}
        </small>
      </div>
      <div className="pl-plot">
        {data.map(([date, tasks], i) => (
          <button
            key={date}
            title={date + " 完成 " + tasks.length + " 项"}
            aria-pressed={detail === date}
            onClick={() => select(detail === date ? "" : date)}
          >
            <span>{tasks.length || ""}</span>
            <i style={{ height: (tasks.length / max) * 70 + "%" }} />
            <small>{days === 7 || i % 5 === 0 ? shortDate(date) : ""}</small>
          </button>
        ))}
      </div>
      {estimated > 0 && (
        <small>其中 {estimated} 项缺少完成时间，按最后修改日期估算。</small>
      )}
      {detail && activity.has(detail) && (
        <div className="pl-breakdown">
          <div className="pl-stat-title">
            <b>
              {detail} 完成 {activity.get(detail)!.length} 项
            </b>
            <button onClick={() => select("")}>收起</button>
          </div>
          {activity.get(detail)?.map((r) => (
            <button key={r.id} onClick={() => plan.open(r.id)}>
              <i style={tone(plan.folder(r).color)} />
              {r.title || "未命名任务"}
            </button>
          ))}
        </div>
      )}
      <div className="pl-stat-title">
        <b>清单完成率</b>
        <small>
          全部任务 · 已完成 {done} / {total}　{percent(done, total)}
        </small>
      </div>
      {groups
        .sort((a, b) => b.total - a.total)
        .map((g) => (
          <div className="pl-rate" key={g.list.id} style={tone(g.list.color)}>
            <span title={g.list.title}>{g.list.title}</span>
            <div>
              <i style={{ width: percent(g.done, g.total) }} />
            </div>
            <small>
              {g.done} / {g.total}
            </small>
            <b>{percent(g.done, g.total)}</b>
          </div>
        ))}
      {!total && <small className="pl-empty">当前清单暂无任务</small>}
    </>
  );
}
