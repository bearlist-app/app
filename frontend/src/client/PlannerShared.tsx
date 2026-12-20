import {
  type CSSProperties,
  type DragEvent,
  type MouseEvent,
  useState,
} from "react";
import { Plus, CornerDownLeft } from "lucide-react";
import { dateKey, day, make, shift, type Item } from "./model";
import { edit, get, save } from "./store";
import { gap, parseQuick } from "./rules";

export type PlannerProps = {
  page: string;
  rows: Item[];
  lists: Item[];
  today: string;
  selected: string;
  open: (id: string) => void;
};
export type Plan = PlannerProps & {
  folder: (r: Item) => Item;
  list: string;
};

export function finish(r: Item) {
  return r.endDate && r.date && r.endDate > r.date ? r.endDate : r.date || "";
}
export const daysBetween = gap;
export const shortDate = (s: string) =>
  day(s).getMonth() + 1 + "/" + day(s).getDate();
export const range = (s: string, n: number) =>
  Array.from({ length: n }, (_, i) => shift(s, i));
export const compare = (a: Item, b: Item) =>
  ((a.date || "z") + (a.time || "")).localeCompare(
    (b.date || "z") + (b.time || ""),
  ) ||
  (b.priority || 0) - (a.priority || 0) ||
  b.created - a.created;
export const minutes = (s: string) =>
  Number(s.slice(0, 2)) * 60 + Number(s.slice(3, 5));
export const clock = (n: number) =>
  String(Math.floor(n / 60)).padStart(2, "0") +
  ":" +
  String(n % 60).padStart(2, "0");
export function period(r: Item) {
  if (!r.date) return "";
  return (
    [shortDate(r.date), r.time].filter(Boolean).join(" ") +
    (r.end || finish(r) !== r.date
      ? " – " +
        [finish(r) !== r.date ? shortDate(finish(r)) : "", r.end]
          .filter(Boolean)
          .join(" ")
      : "")
  );
}
export function moveTo(r: Item, date: string, start?: number | "all") {
  const length = r.date ? daysBetween(r.date, finish(r)) : 0;
  const endDate = length ? shift(date, length) : "";
  if (start === undefined) return { date, endDate };
  if (start === "all") return { date, endDate, time: "", end: "" };
  if (!r.end) return { date, endDate, time: clock(start) };
  const total =
    start +
    Math.max(1, length * 1440 + minutes(r.end) - minutes(r.time || "00:00"));
  return {
    date,
    time: clock(start),
    endDate: total < 1440 ? "" : shift(date, Math.floor(total / 1440)),
    end: clock(total % 1440),
  };
}
export const tone = (color?: string) =>
  ({ "--tone": color || "var(--blue)" }) as CSSProperties;
export function Segments({
  options,
  value,
  set,
}: {
  options: string[];
  value: string;
  set: (v: string) => void;
}) {
  return (
    <div className="pl-switch">
      {options.map((v) => (
        <button key={v} aria-pressed={v === value} onClick={() => set(v)}>
          {v}
        </button>
      ))}
    </div>
  );
}

export function Add({
  plan,
  fields,
  placeholder = "添加任务",
  quick = false,
}: {
  plan: Plan;
  fields: Partial<Item>;
  placeholder?: string;
  quick?: boolean;
}) {
  const [title, set] = useState("");
  return (
    <form
      className="pl-add"
      onSubmit={(e) => {
        e.preventDefault();
        if (!title.trim()) {
          e.currentTarget.querySelector("input")?.focus();
          return;
        }
        const parsed = parseQuick(
          title,
          fields.date || "",
          fields.priority || 0,
          plan.today,
        );
        const r = make("task", parsed.title, {
          list: plan.list || "inbox",
          ...fields,
          ...parsed,
          time: parsed.time || fields.time,
        });
        save([r, ...get().items]);
        set("");
        plan.open(r.id);
      }}
    >
      <button title="添加任务">
        <Plus size={16} />
      </button>
      <input
        id={quick ? "quick" : undefined}
        value={title}
        onChange={(e) => set(e.target.value)}
        placeholder={placeholder}
        aria-label={placeholder}
      />
      {title.trim() && (
        <button className="blue" title="保存任务">
          <CornerDownLeft size={15} />
        </button>
      )}
    </form>
  );
}

const mime = "application/x-bearlist-plan";
type Handle = "move" | "end";
export function drag(row: Item, handle: Handle = "move") {
  return {
    draggable: true,
    onDragStart(e: DragEvent) {
      e.stopPropagation();
      e.dataTransfer.effectAllowed = "move";
      e.dataTransfer.setData(mime, JSON.stringify([row.id, handle]));
    },
  };
}
export function drop(
  apply: (r: Item, e: DragEvent, handle: Handle) => Partial<Item> | undefined,
) {
  return {
    onDragOver(e: DragEvent) {
      if (!e.dataTransfer.types.includes(mime)) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = "move";
      e.currentTarget.classList.add("pl-over");
    },
    onDragLeave(e: DragEvent) {
      if (!e.currentTarget.contains(e.relatedTarget as Node | null))
        e.currentTarget.classList.remove("pl-over");
    },
    onDrop(e: DragEvent) {
      e.currentTarget.classList.remove("pl-over");
      const raw = e.dataTransfer.getData(mime);
      if (!raw) return;
      e.preventDefault();
      let payload;
      try {
        payload = JSON.parse(raw);
      } catch {
        return;
      }
      if (!Array.isArray(payload) || !["move", "end"].includes(payload[1]))
        return;
      const [id, handle] = payload;
      const row = get().items.find(
        (r) => r.kind === "task" && r.id === id && !r.deleted && !r.trash,
      );
      if (!row) return;
      const fields = apply(row, e, handle);
      if (
        fields &&
        Object.keys(fields).some(
          (key) => fields[key as keyof Item] !== row[key as keyof Item],
        )
      )
        edit(id, fields);
    },
  };
}
export function dayAt(e: MouseEvent, days: string[]) {
  const box = e.currentTarget.getBoundingClientRect();
  return days[
    Math.max(
      0,
      Math.min(
        days.length - 1,
        Math.floor(((e.clientX - box.left) / box.width) * days.length),
      ),
    )
  ];
}
export function jumpMonth(date: string, delta: number) {
  const d = day(date);
  const next = new Date(d.getFullYear(), d.getMonth() + delta, 1);
  const last = new Date(next.getFullYear(), next.getMonth() + 1, 0);
  next.setDate(Math.min(d.getDate(), last.getDate()));
  return dateKey(next);
}
