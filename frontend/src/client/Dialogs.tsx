import { useState } from "react";
import { mobile } from "../mobile/mobile";
import { Check, ChevronLeft, X } from "lucide-react";
import { colors, change, make, remove, type Item } from "./model";
import { get, save } from "./store";
export function ListForm({
  list,
  join,
  close,
  go,
}: {
  list?: Item;
  join: () => void;
  close: () => void;
  go: (s: string) => void;
}) {
  const [title, setTitle] = useState(list?.title || ""),
    [color, setColor] = useState(list?.color || colors[0]);
  function drop() {
    if (!list || !confirm("删除清单后，里面的任务会移到收集箱。继续吗？"))
      return;
    save(
      get().items.map((r) =>
        r.id === list.id
          ? remove(r)
          : r.list === list.id
            ? change(r, { list: "inbox" })
            : r,
      ),
    );
    go("inbox");
    close();
  }
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (!title.trim()) return;
        const fields = { title: title.trim(), color };
        if (list)
          save(
            get().items.map((r) => (r.id === list.id ? change(r, fields) : r)),
          );
        else {
          const l = make("list", fields.title, fields);
          save([...get().items, l]);
          go(l.id);
        }
        close();
      }}
    >
      <h2>{list ? "编辑清单" : "新建清单"}</h2>
      <input
        placeholder="清单名称"
        autoFocus
        value={title}
        maxLength={30}
        onChange={(e) => setTitle(e.target.value)}
      />
      <div className="swatches">
        {colors.map((c) => (
          <button
            key={c}
            type="button"
            aria-label={c}
            style={{ background: c }}
            onClick={() => setColor(c)}
          >
            {c === color && <Check size={16} />}
          </button>
        ))}
      </div>
      <div className="line">
        {!list && (
          <button type="button" className="invJoin" onClick={join}>
            加入清单
          </button>
        )}
        {list?.id.startsWith("team:") ? (
          <small>请到协作页退出或解散</small>
        ) : (
          list && (
            <button type="button" className="danger" onClick={drop}>
              删除清单
            </button>
          )
        )}
        <div className="grow" />
        <button type="button" onClick={close}>
          取消
        </button>
        <button className="primary" disabled={!title.trim()}>
          保存
        </button>
      </div>
    </form>
  );
}
export function Dialog({
  settings = false,
  children,
  close,
}: {
  settings?: boolean;
  children: React.ReactNode;
  close: () => void;
}) {
  return (
    <div
      className="shade"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <section
        className={
          settings
            ? mobile
              ? "dialog phoneSettings"
              : "dialog settingsDialog"
            : "dialog"
        }
        role="dialog"
        aria-label={settings ? "设置" : undefined}
        aria-modal="true"
      >
        {settings && mobile ? (
          <div className="phonePrefBar">
            <button
              className="icon"
              title="关闭"
              aria-label="返回"
              onClick={close}
            >
              <ChevronLeft size={24} />
            </button>
            <h2>设置</h2>
          </div>
        ) : (
          <button className="icon close" title="关闭" onClick={close}>
            <X />
          </button>
        )}
        {children}
      </section>
    </div>
  );
}
