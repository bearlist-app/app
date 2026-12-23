import { useState } from "react";
import {
  Paperclip,
  Plus,
  Tag,
  X,
  CornerDownRight,
  ArrowUpLeft,
  Copy,
  Check,
  FileDown,
} from "lucide-react";
import { dateKey, make, type Item, uid } from "./model";
import { get, save, edit } from "./store";
import { download } from "./Integrations";
import { tags, isTeam } from "./rules";
import { ExtraFields } from "./extensions";
export function Activity({
  lists,
  open,
}: {
  lists: Item[];
  open: (id: string) => void;
}) {
  const [list, set] = useState("");
  const events = get()
    .items.filter(
      (t) =>
        !t.deleted &&
        (t.kind === "task" || t.kind === "list") &&
        (!list || t.list === list || t.id === list),
    )
    .flatMap((t) =>
      [
        ...(t.history || []),
        {
          author: "",
          text:
            t.kind === "list" ? "创建清单" : t.isNote ? "新建笔记" : "创建任务",
          at: t.created,
        },
      ]
        .filter((e) => e.at > 10000)
        .map((e) => ({ ...e, t })),
    )
    .sort((a, b) => b.at - a.at);
  const [limit, more] = useState(100);
  return (
    <div className="proform">
      <select
        aria-label="动态清单"
        value={list}
        onChange={(e) => set(e.target.value)}
      >
        <option value="">全部清单</option>
        <option value="inbox">收集箱</option>
        {lists.map((l) => (
          <option key={l.id} value={l.id}>
            {l.title}
          </option>
        ))}
      </select>
      {events.slice(0, limit).map(({ t, author, text, at }, i) => (
        <div className="record proline" key={i}>
          <small>{new Date(at).toLocaleString()}</small>
          <span>
            {author} {text}
          </span>
          {t.kind === "task" ? (
            <button className="blue" onClick={() => open(t.id)}>
              {t.title}
            </button>
          ) : (
            <b>{t.title}</b>
          )}
        </div>
      ))}
      {!events.length && <p>尚无动态</p>}
      {events.length > limit && (
        <button onClick={() => more(limit + 100)}>查看更多</button>
      )}
    </div>
  );
}
export function Extras({ r, open }: { r: Item; open: (id: string) => void }) {
  const [error, fail] = useState(""),
    [saved, set] = useState(false);
  const items = get().items;
  const children = items.filter(
    (v) => v.parent === r.id && !v.trash && !v.deleted,
  );
  const parent = items.find((v) => v.id === r.parent && !v.deleted);
  const patch = (fields: Partial<Item>) => edit(r.id, fields);
  async function attach(files: File[]) {
    try {
      fail("");
      if (files.some((f) => f.size > 10 * 1024 ** 2))
        throw Error("单个附件不能超过 10 MiB");
      if (files.reduce((total, f) => total + f.size, 0) > 100 * 1024 ** 2)
        throw Error("每次选择请控制在 100 MiB 内");
      const added = await Promise.all(
        files.map(async (f) => {
          const data = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result).split(",")[1]);
            reader.onerror = () => reject(Error("文件读取失败"));
            reader.readAsDataURL(f);
          });
          return { id: uid(), data, size: f.size, name: f.name };
        }),
      );
      const all = get().items;
      const row = all.find((v) => v.id === r.id);
      if (!row || row.deleted || row.trash) return;
      if (
        new Blob([JSON.stringify(all)]).size +
          added.reduce((n, f) => n + f.data.length, 0) >
        245 * 1024 ** 2
      )
        throw Error("数据容量不足，请先移除部分附件");
      patch({ files: [...(row.files || []), ...added] });
    } catch (e) {
      fail(String(e));
    }
  }
  return (
    <div className="extras">
      <div className="proline">
        <Tag size={16} />
        {tags(r.tag).map((t) => (
          <button
            key={t}
            className="badge"
            onClick={() =>
              patch({
                tag: tags(r.tag)
                  .filter((v) => v !== t)
                  .join(" "),
              })
            }
          >
            {t}
            <X size={13} />
          </button>
        ))}
        <form
          style={{ flex: 1, minWidth: 85 }}
          onSubmit={(e) => {
            e.preventDefault();
            const input = e.currentTarget.elements.namedItem(
              "tag",
            ) as HTMLInputElement;
            patch({ tag: tags((r.tag || "") + " " + input.value).join(" ") });
            input.value = "";
          }}
        >
          <input
            aria-label="标签"
            name="tag"
            style={{ width: "100%" }}
            placeholder="添加标签，回车确认"
            list="tag-options"
          />
        </form>
        <datalist id="tag-options">
          {[...new Set(items.flatMap((t) => tags(t.tag)))].map((t) => (
            <option key={t}>{t}</option>
          ))}
        </datalist>
      </div>
      {!r.isNote && (
        <>
          {parent && (
            <button className="blue" onClick={() => open(parent.id)}>
              <ArrowUpLeft />
              返回 {parent.title}
            </button>
          )}
          <details open={!!children.length}>
            <summary>子任务 · {children.length}</summary>
            {children.map((v) => (
              <div className="proline" key={v.id}>
                <CornerDownRight size={15} />
                <button
                  className={v.done ? "strike" : ""}
                  onClick={() => open(v.id)}
                >
                  {v.title}
                </button>
                <small>{v.date}</small>
              </div>
            ))}
            <form
              className="proline"
              onSubmit={(e) => {
                e.preventDefault();
                const field = e.currentTarget.elements.namedItem(
                  "child",
                ) as HTMLInputElement;
                if (!field.value.trim()) return;
                const child = make("task", field.value.trim(), {
                  parent: r.id,
                  list: r.list,
                  date: r.date || dateKey(),
                });
                save([child, ...get().items]);
                if (r.demo) patch({ demo: false });
                field.value = "";
              }}
            >
              <input required name="child" placeholder="独立子任务" />
              <button title="创建子任务">
                <Plus />
              </button>
            </form>
          </details>
        </>
      )}
      <div className="proline">
        <label className="pick">
          <Paperclip size={16} />
          附件 {r.files?.length || ""}
          <input
            type="file"
            aria-label="添加附件"
            multiple
            onChange={(e) => {
              void attach(Array.from(e.target.files || []));
              e.target.value = "";
            }}
          />
        </label>
        <div className="grow" />
        {!isTeam(r) && (
          <button
            className="pick"
            onClick={() => {
              const t = make("template", r.title, {
                list: r.list,
                tag: r.tag,
                priority: r.priority,
                note: r.note,
                steps: r.steps?.map((s) => ({
                  id: uid(),
                  title: s.title,
                  done: false,
                })),
              });
              save([...get().items, t]);
              set(true);
            }}
            disabled={saved}
          >
            {saved ? <Check size={15} /> : <Copy size={15} />}
            {saved ? "已存为模板" : "存为模板"}
          </button>
        )}
      </div>
      {r.files?.map((f) => (
        <div key={f.id} className="proline">
          <button
            className="filename blue"
            onClick={() =>
              download(f.name, f.data).catch((e) => fail(String(e)))
            }
          >
            <FileDown size={15} />
            {f.name}
          </button>
          <small>{Math.ceil(f.size / 1024)} KB</small>
          <button
            title="移除附件"
            onClick={() => {
              if (confirm("移除附件？"))
                patch({ files: r.files?.filter((v) => v.id !== f.id) });
            }}
          >
            <X size={14} />
          </button>
        </div>
      ))}
      {error && <small className="danger">{error}</small>}
      <details>
        <summary>负责人、评论与动态 {r.comments?.length || ""}</summary>
        <ExtraFields r={r} />
      </details>
    </div>
  );
}
export function Alarms({ r }: { r: Item }) {
  const selected = [r.reminder, ...(r.alerts || [])].filter(
    Boolean,
  ) as string[];
  return (
    <>
      <div className="alarm" aria-label="附加提醒">
        {["0", "5", "10", "15", "30", "60", "120", "1440"].map((v) => (
          <button
            key={v}
            disabled={
              !r.time || (!selected.includes(v) && selected.length >= 5)
            }
            aria-pressed={selected.includes(v)}
            onClick={() => {
              const next = selected.includes(v)
                ? selected.filter((x) => x !== v)
                : [...selected, v];
              edit(r.id, { reminder: next[0] || "", alerts: next.slice(1) });
            }}
          >
            {v === "0" ? "准时" : v === "1440" ? "提前一天" : "提前" + v + "分"}
          </button>
        ))}
      </div>
      <label>
        <input
          type="checkbox"
          disabled={!r.time}
          checked={!!r.persistent}
          onChange={(e) => edit(r.id, { persistent: e.target.checked })}
        />{" "}
        持续提醒（到期后每 5 分钟）
      </label>
      <small>最多 5 个提醒，关闭到托盘后仍可用。</small>
    </>
  );
}
