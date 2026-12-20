import { useReport } from "./PlannerReport";
import { Tick } from "./Editor";
import { edit } from "./store";
import {
  Event,
  grid,
  weekday,
  resizeDay,
  type Schedule,
} from "./PlannerCalendar";
import {
  daysBetween,
  period,
  moveTo,
  drag,
  drop,
  dayAt,
  shortDate,
  finish,
} from "./PlannerShared";
export function extraSchedule(page: string) {
  return page === "timeline"
    ? { modes: ["7 天", "14 天", "30 天"], initial: "14 天", View: Timeline }
    : undefined;
}
function Timeline(schedule: Schedule) {
  const { days, plan, choose } = schedule;
  const { result, notice } = useReport<{ columns: [number, number][] }>({
    feature: "timeline",
    days: days.length,
    spans: plan.rows.map((r) => [
      daysBetween(days[0], r.date!),
      daysBetween(days[0], finish(r)),
    ]),
  });
  if (!result) return notice;
  return (
    <div className="pl-sheet">
      <div className="pl-timeline" style={grid(days.length)}>
        <div className="pl-track">
          <b>任务 · {plan.rows.length}</b>
          <div>
            {days.map((s) => (
              <button
                key={s}
                className={s === plan.today ? "pl-today" : ""}
                title={s}
                onClick={() => choose(s)}
                {...drop((r, _, handle) =>
                  handle === "end" ? resizeDay(r, s) : moveTo(r, s),
                )}
              >
                <small>{weekday(s)}</small>
                <b>{shortDate(s)}</b>
              </button>
            ))}
          </div>
        </div>
        {plan.rows.map((r, i) => {
          const gridColumn = result.columns[i].join(" / ");
          return (
            <div key={r.id} className="pl-track">
              <div className="pl-task" {...drag(r)}>
                <Tick
                  done={r.done}
                  level={r.priority}
                  onClick={() => edit(r.id, { done: !r.done })}
                />
                <button
                  className={r.done ? "strike" : ""}
                  title={r.title + " · " + period(r)}
                  onClick={() => plan.open(r.id)}
                >
                  {r.title || "未命名任务"}
                </button>
              </div>
              <div
                className="pl-trackline"
                {...drop((task, e, handle) =>
                  handle === "end"
                    ? resizeDay(task, dayAt(e, days))
                    : moveTo(task, dayAt(e, days)),
                )}
              >
                {days.map((s, i) => (
                  <i
                    key={s}
                    className={s === plan.today ? "pl-picked" : ""}
                    style={{ gridColumn: i + 1, gridRow: 1 }}
                  />
                ))}
                <Event
                  plan={plan}
                  row={r}
                  style={{ gridColumn, gridRow: 1 }}
                  resize={finish(r) <= days[days.length - 1]}
                />
              </div>
            </div>
          );
        })}
      </div>
      {!plan.rows.length && (
        <small className="pl-empty">这段时间暂无任务</small>
      )}
    </div>
  );
}
