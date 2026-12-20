import { dateKey, day, shift, type Item } from "./model";
export const repeatNames: Record<string, string> = {
  day: "每天",
  work: "工作日",
  week: "每周",
  month: "每月",
  year: "每年",
};
export const isTeam = (r: Item) =>
  r.id.startsWith("team:") || !!r.list?.startsWith("team:");
export const tags = (s = "") => [
  ...new Set(s.split(/[\s#，,、]+/).filter(Boolean)),
];
export function advance(start: string, mode: string, anchor?: number) {
  if (mode === "week") return shift(start, 7);
  if (mode === "work") {
    let d = shift(start, 1);
    while ([6, 0].includes(day(d).getDay())) d = shift(d, 1);
    return d;
  }
  if (mode === "month" || mode === "year") {
    const d = day(start),
      n = anchor || d.getDate();
    d.setDate(1);
    d.setMonth(d.getMonth() + (mode === "month" ? 1 : 12));
    d.setDate(
      Math.min(n, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()),
    );
    return dateKey(d);
  }
  return shift(start, 1);
}
export const gap = (a: string, b: string) =>
  Math.round((day(b).getTime() - day(a).getTime()) / 86400000);
export function instance(r: Item, date: string) {
  const delta = r.date ? gap(r.date, date) : 0;
  return {
    date,
    endDate: r.endDate ? shift(r.endDate, delta) : "",
    steps: r.steps?.map((s) => ({
      ...s,
      done: false,
      alert: s.alert
        ? shift(s.alert.slice(0, 10), delta) + s.alert.slice(10)
        : "",
    })),
  };
}
export function parseQuick(
  input: string,
  base: string,
  level: number,
  today = dateKey(),
) {
  let title = input.trim(),
    date = base,
    time = "",
    priority = level,
    repeat = "";
  const tag: string[] = [];
  title = title.replace(/(?:^|\s)#([^#\s]+)/gu, (_, t) => {
    tag.push(t);
    return " ";
  });
  title = title.replace(/(?:^|\s)(!{1,3})(?=\s|$)/, (_, v) => {
    priority = v.length;
    return " ";
  });
  title = title.replace(/每周([一二三四五六日天])/, (_, w) => {
    repeat = "week";
    return "周" + w;
  });
  title = title.replace(
    /每天|每周(?![一二三四五六日天])|每月|每年|工作日/,
    (v) => {
      repeat = Object.keys(repeatNames).find((k) => repeatNames[k] === v) || "";
      return " ";
    },
  );
  title = title.replace(
    /今天|明天|后天|(?:下|本)?周[一二三四五六日天]|\d{4}-\d{2}-\d{2}/,
    (v) => {
      if (v.includes("周")) {
        let delta =
          "一二三四五六日".indexOf(v.slice(-1).replace("天", "日")) -
          ((day(today).getDay() + 6) % 7);
        if (v.startsWith("下") || (!v.startsWith("本") && delta < 0))
          delta += 7;
        date = shift(today, delta);
      } else if (v.includes("-")) {
        if (dateKey(day(v)) !== v) return v;
        date = v;
      } else date = shift(today, ["今天", "明天", "后天"].indexOf(v));
      return " ";
    },
  );
  title = title.replace(
    /(上午|下午|晚上|中午|早上)?\s*(?<!\d)([01]?\d|2[0-3])(?:[:：]([0-5]\d)|点(半)?)(?!\d)/,
    (_, period, h, m, half) => {
      const hour = Number(h);
      time =
        String(
          hour +
            (["下午", "晚上", "中午"].includes(period) && hour < 12 ? 12 : 0),
        ).padStart(2, "0") +
        ":" +
        (half ? "30" : m || "00");
      return " ";
    },
  );
  if (time || repeat) date = date || today;
  return {
    title: title.trim().replace(/\s+/g, " ") || input.trim(),
    priority,
    date,
    time,
    repeat,
    tag: tag.join(" "),
  };
}
export function activity(r: Item, fields: Partial<Item>, author: string) {
  const names: Record<string, string> = {
    title: "编辑标题",
    note: "更新备注",
    date: "调整日程",
    time: "调整时间",
    end: "调整结束时间",
    endDate: "调整结束日期",
    steps: "更新检查项",
    tag: "调整标签",
    repeat: "修改重复规则",
    reminder: "设置提醒",
    alerts: "设置提醒",
    persistent: "修改持续提醒",
    priority: "调整优先级",
    files: "更新附件",
    stage: "调整看板状态",
    quadrant: "调整象限",
    list: "移动清单",
    assignee: "修改负责人",
    comments: "更新评论",
    isNote: "转换类型",
  };
  const text =
    fields.trash !== undefined
      ? fields.trash
        ? "移入垃圾桶"
        : "恢复任务"
      : fields.done !== undefined
        ? fields.done
          ? "完成任务"
          : "重新打开"
        : names[Object.keys(fields)[0]] || "更新内容";
  const at = Date.now(),
    old = r.history || [],
    last = old[0];
  return [
    { text, author, at },
    ...old.slice(
      last &&
        last.text === text &&
        last.author === author &&
        at - last.at < 30000
        ? 1
        : 0,
      100,
    ),
  ];
}

export function anniversaryDate(r: Item, today: string) {
  let target = r.date || today;
  if (r.yearly && target < today) {
    const origin = day(target);
    let y = day(today).getFullYear();
    do {
      target = dateKey(
        new Date(
          y,
          origin.getMonth(),
          Math.min(
            origin.getDate(),
            new Date(y, origin.getMonth() + 1, 0).getDate(),
          ),
        ),
      );
      y++;
    } while (target < today);
  }
  return target;
}
