export type Step = { id: string; title: string; done: boolean; alert?: string };
export type Item = {
  kind: "task" | "list" | "habit" | "anniversary" | "filter" | "template";
  endDate?: string;
  stage?: string;
  quadrant?: number;
  completedAt?: number;
  assignee?: string;
  comments?: { id: string; author: string; text: string; at: number }[];
  history?: { at: number; text: string; author: string }[];
  parent?: string;
  isNote?: boolean;
  days?: string[];
  alerts?: string[];
  persistent?: boolean;
  files?: { id: string; name: string; data: string; size: number }[];
  yearly?: boolean;
  anchor?: number;
  source?: string;
  id: string;
  title: string;
  updated: number;
  created: number;
  rev: string;
  color?: string;
  list?: string;
  date?: string;
  time?: string;
  end?: string;
  repeat?: string;
  reminder?: string;
  note?: string;
  priority?: number;
  tag?: string;
  steps?: Step[];
  done?: boolean;
  trash?: boolean;
  deleted?: boolean;
  demo?: boolean;
};
export const colors = [
  "#5377ef",
  "#24b38c",
  "#9768e9",
  "#ef8655",
  "#e7648d",
  "#55accc",
];
export const priority = ["#b5bdcc", "#5e8df3", "#f2a142", "#f16166"];
export const labels = ["无优先级", "低优先级", "中优先级", "高优先级"];
export const modKey = navigator.platform?.includes("Mac") ? "⌘" : "Ctrl";
export const uid = () => {
  if (crypto.randomUUID) return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 15) | 64;
  b[8] = (b[8] & 63) | 128;
  return Array.from(
    b,
    (v, i) =>
      ([4, 6, 8, 10].includes(i) ? "-" : "") + v.toString(16).padStart(2, "0"),
  ).join("");
};
export const dateKey = (d = new Date()) =>
  [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, "0"),
    String(d.getDate()).padStart(2, "0"),
  ].join("-");
export const day = (s: string) => new Date(s + "T12:00:00");
export function shift(s: string, n: number) {
  const d = day(s);
  d.setDate(d.getDate() + n);
  return dateKey(d);
}
export function pretty(s: string) {
  const d = day(s);
  return (
    d.getMonth() +
    1 +
    "月" +
    d.getDate() +
    "日 周" +
    "日一二三四五六"[d.getDay()]
  );
}
export function make(
  kind: Item["kind"],
  title: string,
  props: Partial<Item> = {},
): Item {
  return {
    kind,
    title,
    id: (props.list?.startsWith("team:") ? props.list + ":" : "") + uid(),
    rev: uid(),
    created: Date.now(),
    updated: Date.now(),
    ...props,
  };
}
export function seed(): Item[] {
  const lists = ["工作", "个人", "学习", "健康"].map((t, i) =>
    make("list", t, {
      id: "l" + i,
      color: colors[i],
      updated: 1,
      created: i,
      rev: "initial",
    }),
  );
  const today = dateKey();
  function sample(title: string, l: number, fields: Partial<Item> = {}) {
    return make("task", title, {
      demo: true,
      list: l < 0 ? "inbox" : lists[l].id,
      date: today,
      ...fields,
    });
  }
  const data = [
    sample("准备产品周会材料", 0, {
      time: "10:00",
      priority: 3,
      tag: "会议",
      note: "整理本周项目进展，确认下周的重点计划。",
      steps: ["汇总本周数据", "更新项目进度", "整理会议议程"].map(
        (title, i) => ({ id: uid(), title, done: i === 0 }),
      ),
    }),
    sample("跟进首页设计进度", 0, { time: "11:30", priority: 2, tag: "设计" }),
    sample("午间慢跑 30 分钟", 3, { time: "12:30" }),
    sample("阅读《设计心理学》", 2, { priority: 1, tag: "阅读" }),
    sample("购买咖啡豆", 1),
    sample("整理本周学习笔记", 2, { time: "20:00" }),
    sample("查看工作邮件", 0, { done: true }),
    sample("晨间拉伸", 3, { done: true }),
    sample("预约洗牙", -1, { date: "" }),
    sample("整理旅行照片", -1, { date: "" }),
    sample("提交本周工作总结", 0, { date: shift(today, 1) }),
    sample("给绿植浇水", 1, { date: shift(today, 2) }),
    sample("学习 Go 并发编程", 2, { date: shift(today, 3) }),
  ];
  return [
    ...lists,
    ...data.map((r, i) => ({ ...r, created: Date.now() - i * 1000 })),
  ];
}
export function change(r: Item, fields: Partial<Item>): Item {
  return {
    ...r,
    ...fields,
    updated: Math.max(Date.now(), r.updated + 1),
    rev: uid(),
    demo: false,
  };
}
export function remove(r: Item) {
  return change(
    {
      kind: r.kind,
      list: r.list,
      id: r.id,
      title: "",
      created: r.created,
      updated: r.updated,
      rev: r.rev,
    },
    { deleted: true },
  );
}
export function merge(local: Item[], remote: Item[]) {
  const map = new Map(local.map((r) => [r.id, r]));
  for (const r of remote) {
    const old = map.get(r.id);
    if (
      !old ||
      r.updated > old.updated ||
      (r.updated === old.updated && r.rev > old.rev)
    )
      map.set(r.id, r);
  }
  return [...map.values()];
}
