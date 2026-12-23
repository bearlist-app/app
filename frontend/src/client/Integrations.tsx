import { useEffect, useState } from "react";
import ICAL from "ical.js";
import { FileDown, RefreshCw } from "lucide-react";
import { api, get, save, subscribe, requestAccount } from "./store";
import { make, change, remove, shift, dateKey, type Item } from "./model";
export const native = api as typeof api & {
  ShowWidget(kind: string): Promise<void>;
  CloseWidget(kind: string): Promise<void>;
  UpdateWidget(kind: string, raw: string): Promise<void>;
  Download(name: string, data: string): Promise<void>;
  Services(): Promise<Record<string, string>>;
  SetService(name: string, val: string): Promise<void>;
  CalendarData(): Promise<string>;
};
export async function download(name: string, data: string) {
  if (native) return native.Download(name, data);
  const a = document.createElement("a");
  a.href = "data:application/octet-stream;base64," + data;
  a.download = name;
  a.click();
}
function parts(t: ICAL.Time) {
  if (t.isDate) return { date: t.toString(), time: "" };
  const d = t.toJSDate();
  return { date: dateKey(d), time: d.toTimeString().slice(0, 5) };
}
export function readCalendar(raw: string, sub = false) {
  if (raw.length > 8 * 1024 * 1024 || !raw.includes("BEGIN:VCALENDAR"))
    throw Error("请使用有效的 ICS 文件（上限 8 MiB）");
  const calendar = new ICAL.Component(ICAL.parse(raw));
  for (const z of calendar.getAllSubcomponents("vtimezone"))
    ICAL.TimezoneService.register(z);
  const items: Item[] = [],
    today = dateKey(),
    end = shift(today, 366),
    start = shift(today, -90);
  const events = calendar
    .getAllSubcomponents("vevent")
    .map((c) => new ICAL.Event(c));
  const overrides = events.filter((e) => e.isRecurrenceException());
  for (const event of events) {
    if (
      event.isRecurrenceException() ||
      event.component.getFirstPropertyValue("status") === "CANCELLED"
    )
      continue;
    for (const v of overrides)
      if (v.uid === event.uid) event.relateException(v);
    const it = event.iterator();
    for (let i = 0; i < 5000; i++) {
      const k = it.next();
      if (!k) break;
      const occurrence = event.getOccurrenceDetails(k);
      if (
        occurrence.item.component.getFirstPropertyValue("status") ===
        "CANCELLED"
      )
        continue;
      const a = parts(occurrence.startDate),
        b = parts(occurrence.endDate);
      if (event.isRecurring() && a.date > end) break;
      if (event.isRecurring() && a.date < start) continue;
      const until = occurrence.endDate.isDate ? shift(b.date, -1) : b.date;
      const title = occurrence.item.summary || "日历事件";
      const data = {
        list: "inbox",
        ...a,
        endDate: until > a.date ? until : "",
        end: b.time && (until > a.date || b.time > a.time) ? b.time : "",
        note: [occurrence.item.location, occurrence.item.description]
          .filter(Boolean)
          .join("\n"),
        tag: "日历",
        source: sub ? "subscription" : "import",
      };
      items.push(
        make(
          "task",
          title,
          sub
            ? { ...data, id: "ical:" + event.uid + ":" + k.toString() }
            : data,
        ),
      );
      if (items.length > 6000) throw Error("事件过多，请拆分日历");
      if (!event.isRecurring()) break;
    }
  }
  return items;
}
let doing = false;
export async function refreshCalendar() {
  if (!native || doing || !get().member.allowed.integrations) return;
  doing = true;
  try {
    const data = await native.CalendarData();
    if (!data) return;
    const rows = readCalendar(data, true);
    const table = new Map(rows.map((r) => [r.id, r]));
    const updated = get().items.map((r) => {
      const v = table.get(r.id);
      if (!v) return r.source === "subscription" && !r.deleted ? remove(r) : r;
      table.delete(r.id);
      const fields = {
        title: v.title,
        note: v.note,
        date: v.date,
        time: v.time,
        endDate: v.endDate,
        end: v.end,
      };
      if (
        !r.deleted &&
        Object.entries(fields).every(
          ([k, val]) => (r[k as keyof Item] || "") === (val || ""),
        )
      )
        return r;
      if (r.deleted)
        return change({ ...v, updated: Math.max(v.updated, r.updated) }, {});
      return change(r, fields);
    });
    save([...updated, ...table.values()]);
    return rows.length;
  } finally {
    doing = false;
  }
}
export function startCalendar() {
  if (!native) return;
  const run = () =>
    refreshCalendar().catch((e) =>
      window.dispatchEvent(
        new CustomEvent("bear-error", { detail: String(e) }),
      ),
    );
  let enabled = get().member.allowed.integrations;
  subscribe(() => {
    const next = get().member.allowed.integrations;
    if (enabled === next) return;
    enabled = next;
    if (enabled) void run();
  });
  if (enabled) void run();
  window.setInterval(run, 1800000);
}
const toTime = (s: string) => ICAL.Time.fromString(s, null);
async function verifyCalendarAccess() {
  const access = await requestAccount("", "member/access");
  if (access.allowed?.integrations !== true) throw Error("第三方关联需要 VIP");
}
async function exportCalendar() {
  await verifyCalendarAccess();
  const cal = new ICAL.Component("vcalendar");
  cal.updatePropertyWithValue("version", "2.0");
  cal.updatePropertyWithValue("prodid", "-//BearList//CN");
  for (const r of get().items) {
    if (r.kind !== "task" || r.isNote || !r.date || r.trash || r.deleted)
      continue;
    const e = new ICAL.Event();
    e.uid = r.id;
    e.summary = r.title;
    e.description = r.note || "";
    e.startDate = toTime(r.date + (r.time ? "T" + r.time + ":00" : ""));
    if (r.end) e.endDate = toTime((r.endDate || r.date) + "T" + r.end + ":00");
    else if (!r.time) e.endDate = toTime(shift(r.endDate || r.date, 1));
    e.component.updatePropertyWithValue(
      "dtstamp",
      ICAL.Time.now().convertToZone(ICAL.Timezone.utcTimezone),
    );
    cal.addSubcomponent(e.component);
  }
  return download(
    "小熊日程.ics",
    btoa(
      Array.from(new TextEncoder().encode(cal.toString()), (c) =>
        String.fromCharCode(c),
      ).join(""),
    ),
  );
}
export function Integrations() {
  const [status, set] = useState<Record<string, string>>({}),
    [message, say] = useState(""),
    [token, key] = useState(""),
    [url, address] = useState("");
  useEffect(() => {
    if (native) native.Services().then(set);
  }, []);
  async function run(fn: () => Promise<unknown>) {
    try {
      say("处理中…");
      const n = await fn();
      say(typeof n === "number" ? "已读取 " + n + " 条日程" : "操作完成");
    } catch (e) {
      say(String(e));
    } finally {
      if (native) set(await native.Services());
    }
  }
  return (
    <div className="linkPanel">
      <section>
        <h3>第三方日历</h3>
        <p>
          导入 ICS 文件或通过 HTTPS 订阅。重复日程显示过去 90
          天和未来一年。事件将加入收集箱并参与个人云同步。
        </p>
        <div className="proline">
          <input
            type="file"
            aria-label="导入日历"
            accept=".ics"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f)
                void run(async () => {
                  await verifyCalendarAccess();
                  const rows = readCalendar(await f.text());
                  save([...rows, ...get().items]);
                  return rows.length;
                });
              e.target.value = "";
            }}
          />
          <button className="blue" onClick={() => run(exportCalendar)}>
            <FileDown />
            导出日历
          </button>
        </div>
        <p>
          每 30 分钟刷新一次，订阅源的内容会覆盖本机对此事件的日程修改。
          {status.calendar}
        </p>
        <div className="proline">
          <input
            type="password"
            aria-label="订阅地址"
            placeholder="https://…/calendar.ics"
            value={url}
            onChange={(e) => address(e.target.value)}
          />
          <button
            disabled={!url.trim() || !native}
            className="primary"
            onClick={() =>
              run(async () => {
                await native.SetService("calendar", url);
                address("");
                return refreshCalendar();
              })
            }
          >
            订阅
          </button>
          {status.calendar && (
            <>
              <button onClick={() => run(refreshCalendar)}>
                <RefreshCw />
                刷新
              </button>
              <button
                onClick={() =>
                  run(async () => {
                    await native.SetService("calendar", "");
                    save(
                      get().items.map((r) =>
                        r.source === "subscription" ? remove(r) : r,
                      ),
                    );
                  })
                }
              >
                取消订阅并移除事件
              </button>
            </>
          )}
        </div>
      </section>
      <section>
        <h3>微信提醒 · PushPlus</h3>
        <p>
          在 PushPlus
          绑定微信，填写个人令牌。启用后，程序会将本机到期提醒的标题和时间发给
          PushPlus，由其转到绑定的微信。需保持程序运行。{status.wechat}
        </p>
        <div className="proline">
          <input
            type="password"
            placeholder="PushPlus Token"
            value={token}
            onChange={(e) => key(e.target.value)}
          />
          <button
            className="primary"
            disabled={!native || !token.trim()}
            onClick={() =>
              run(async () => {
                await native.SetService("wechat", token);
                key("");
              })
            }
          >
            启用微信提醒
          </button>
          {status.wechat && (
            <button onClick={() => run(() => native.SetService("wechat", ""))}>
              关闭微信提醒
            </button>
          )}
        </div>
      </section>
      <p role="status">{message}</p>
      {!native && <p>请在桌面版中配置订阅和微信提醒。</p>}
    </div>
  );
}
