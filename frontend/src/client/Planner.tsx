import { useState, type ReactNode } from "react";
import {
  ArrowRightLeft,
  ChevronDown,
  ListChecks,
  Pin,
  RotateCcw,
} from "lucide-react";
import { labels, priority, type Item } from "./model";
import { edit } from "./store";
import { Tick } from "./Editor";
import {
  Add,
  compare,
  drag,
  drop,
  finish,
  period,
  Segments,
  tone,
  type Plan,
  type PlannerProps,
} from "./PlannerShared";
import { CalendarPlan } from "./PlannerCalendar";
import { extraPlanner } from "./extraPlanner";
import "./planner.css";

export function Planner(props: PlannerProps) {
  const [chosen, set] = useState("");
  const inbox: Item = {
    id: "inbox",
    title: "收集箱",
    kind: "list",
    rev: "",
    created: 0,
    updated: 0,
  };
  const folders = new Map(props.lists.map((r) => [r.id, r]));
  const folder = (r: Item) => folders.get(r.list || "") || inbox;
  const list = chosen === inbox.id || folders.has(chosen) ? chosen : "";
  const rows = props.rows.filter((r) => !list || folder(r).id === list);
  const plan = { ...props, rows, folder, list };
  const filter = (
    <label className="pl-filter">
      <select
        aria-label="筛选清单"
        value={list}
        onChange={(e) => set(e.target.value)}
      >
        <option value="">全部清单</option>
        {[inbox, ...props.lists].map((r) => (
          <option key={r.id} value={r.id}>
            {r.title}
          </option>
        ))}
      </select>
      <ChevronDown size={15} />
    </label>
  );
  return (
    <div className="planner" key={props.page}>
      {extraPlanner(plan, filter) ??
        (props.page === "board" || props.page === "matrix" ? (
          <Lanes plan={plan} filter={filter} />
        ) : (
          <CalendarPlan plan={plan} filter={filter} />
        ))}
    </div>
  );
}

type Lane = { name: string; color?: string; fields: Partial<Item> };
const stages: Lane[] = [
  { name: "待办", color: "#91a0ba", fields: { stage: "todo", done: false } },
  {
    name: "进行中",
    color: "var(--blue)",
    fields: { stage: "doing", done: false },
  },
  { name: "已完成", color: "#26b18b", fields: { done: true } },
];
const levels: Lane[] = [3, 2, 1, 0].map((i) => ({
  name: labels[i],
  color: priority[i],
  fields: { priority: i },
}));
const quadrants: Lane[] = [
  "重要且紧急",
  "重要不紧急",
  "紧急不重要",
  "不重要不紧急",
].map((name, i) => ({
  name,
  color: ["#ed646a", "#ef9d37", "var(--blue)", "#30ad90"][i],
  fields: { quadrant: i + 1 },
}));
function automatic(r: Item, today: string) {
  const urgent = !!r.date && finish(r) <= today;
  return ((r.priority || 0) >= 2 ? 0 : 2) + (urgent ? 0 : 1);
}

function Lanes({ plan, filter }: { plan: Plan; filter: ReactNode }) {
  const matrix = plan.page === "matrix";
  const [mode, setMode] = useState("按进度");
  const [include, setInclude] = useState(false);
  const byPriority = !matrix && mode === "按优先级";
  const lanes = matrix ? quadrants : byPriority ? levels : stages;
  const groups = lanes.map(() => [] as Item[]);
  function changeLane(r: Item, fields: Partial<Item>) {
    if (fields.stage && !r.done) return { stage: fields.stage };
    return fields;
  }
  const index = (r: Item) =>
    matrix
      ? r.quadrant && r.quadrant >= 1 && r.quadrant <= 4
        ? r.quadrant - 1
        : automatic(r, plan.today)
      : byPriority
        ? 3 - (r.priority || 0)
        : r.done
          ? 2
          : r.stage === "doing"
            ? 1
            : 0;
  for (const row of plan.rows) {
    if ((matrix || byPriority) && !include && row.done) continue;
    (groups[index(row)] || groups[0]).push(row);
  }
  return (
    <>
      <div className="pl-bar">
        {matrix ? (
          <small>按优先级和截止日自动归类，可拖动调整</small>
        ) : (
          <Segments
            options={["按进度", "按优先级"]}
            value={mode}
            set={setMode}
          />
        )}
        <div className="grow" />
        {(byPriority || matrix) && (
          <label className="pl-check">
            <input
              type="checkbox"
              checked={include}
              onChange={(e) => setInclude(e.target.checked)}
            />
            显示已完成
          </label>
        )}
        {filter}
      </div>
      <div className={"pl-lanes " + (matrix ? "pl-matrix" : "pl-board")}>
        {lanes.map(({ name, color, fields }, i) => (
          <section
            key={name}
            style={tone(color)}
            {...drop((r) =>
              index(r) === i ? undefined : changeLane(r, fields),
            )}
          >
            <header>
              <i />
              {name}
              <small>{groups[i].length}</small>
            </header>
            {!fields.done && (
              <Add
                plan={plan}
                fields={fields}
                quick={i === 0}
                placeholder={"添加" + name + "任务"}
              />
            )}
            <div className="pl-cards">
              {groups[i].sort(compare).map((r) => {
                const list = plan.folder(r);
                return (
                  <div
                    key={r.id}
                    {...drag(r)}
                    className={
                      "pl-card " + (r.id === plan.selected ? "pl-chosen" : "")
                    }
                  >
                    <Tick
                      done={r.done}
                      level={r.priority}
                      title={r.done ? "取消完成" : "完成任务"}
                      onClick={() => edit(r.id, { done: !r.done })}
                    />
                    <button
                      className="pl-summary"
                      onClick={() => plan.open(r.id)}
                    >
                      <span className={r.done ? "strike" : ""}>
                        {r.title || "未命名任务"}
                      </span>
                      <small>
                        {r.date && (
                          <span
                            className={
                              !r.done && finish(r) < plan.today ? "danger" : ""
                            }
                          >
                            {period(r)}
                          </span>
                        )}
                        {!!r.steps?.length && (
                          <span>
                            <ListChecks size={13} />
                            {r.steps.filter((t) => t.done).length}/
                            {r.steps.length}
                          </span>
                        )}
                        <span>
                          <i style={tone(list.color)} />
                          {list.title}
                        </span>
                      </small>
                    </button>
                    <label className="pl-change" title="移动任务">
                      {matrix && r.quadrant ? (
                        <Pin size={14} />
                      ) : (
                        <ArrowRightLeft size={14} />
                      )}
                      <select
                        aria-label={"移动" + r.title}
                        value={i}
                        onChange={(e) => {
                          const next = Number(e.target.value);
                          edit(
                            r.id,
                            next < 0
                              ? { quadrant: undefined }
                              : changeLane(r, lanes[next].fields),
                          );
                        }}
                      >
                        {lanes.map((l, j) => (
                          <option value={j} key={l.name}>
                            {l.name}
                          </option>
                        ))}
                        {matrix && <option value={-1}>恢复自动归类</option>}
                      </select>
                    </label>
                  </div>
                );
              })}
              {!groups[i].length && (
                <small className="pl-empty">
                  {fields.done ? "完成的任务会显示在这里" : "拖动任务到这里"}
                </small>
              )}
            </div>
          </section>
        ))}
      </div>
      {matrix && (
        <small className="pl-tip">
          <RotateCcw size={13} />
          中、高优先级为重要，今天到期或已过期为紧急。点击图钉可恢复自动归类。
        </small>
      )}
    </>
  );
}
