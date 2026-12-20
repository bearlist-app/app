import { SettingsExtension } from "./extensions";
import { Updates } from "./Updates";
import { mobile } from "../mobile/mobile";
import { modKey } from "./model";
import { useEffect, useState } from "react";
import { Check, Cloud, RefreshCw, X } from "lucide-react";
import { colors, change, make, remove, type Item } from "./model";
import { api, get, save, sync, logout, schedule, importLocal } from "./store";
export function ListForm({
  list,
  close,
  go,
}: {
  list?: Item;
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
export function Settings({ widgets }: { widgets: React.ReactNode }) {
  const state = get();
  const [error, fail] = useState("");
  const [legacy, setLegacy] = useState(false);
  useEffect(() => {
    void api?.LegacyAvailable?.().then(setLegacy);
  }, []);
  return (
    <>
      <h2>设置</h2>
      {state.user && (
        <>
          <h3>
            <Cloud />
            账号与同步
          </h3>
          <SettingsExtension />
          <section className="accountBox">
            <div className="accountName">
              <b>{state.user}</b>
              <button
                disabled={state.busy}
                onClick={() => void logout().catch((e) => fail(String(e)))}
              >
                退出登录
              </button>
            </div>
            <label>
              同步方式
              <select
                aria-label="同步方式"
                disabled={state.manualOnly}
                value={state.interval}
                onChange={(e) => schedule(Number(e.target.value))}
              >
                <option value={-1}>智能同步</option>
                <option value={0}>仅手动</option>
                {[1, 5, 15, 30, 60].map((n) => (
                  <option key={n} value={n}>
                    每 {n} 分钟
                  </option>
                ))}
              </select>
            </label>
            <div className="accountName">
              <small
                role="status"
                className={state.error || error ? "danger" : ""}
              >
                {error ||
                  state.error ||
                  (state.busy
                    ? "正在同步…"
                    : state.pending
                      ? "有待同步的更改"
                      : state.last
                        ? "上次同步 " + state.last
                        : "尚未同步")}
              </small>
              <button className="primary" onClick={sync} disabled={state.busy}>
                <RefreshCw size={15} />
                立即同步
              </button>
            </div>
            <small>
              {state.interval === 0
                ? state.manualOnly ? "已在安装时选择仅手动同步和检查更新。" : "仅在点击立即同步时传输个人清单。"
                : state.interval === -1
                  ? "登录、编辑、重连、返回窗口及每分钟自动同步。"
                  : "登录时同步一次，随后按所选间隔同步。"}
              {mobile &&
                state.interval !== 0 &&
                "手机切到后台后定时器可能暂停。"}
            </small>
          </section>
        </>
      )}
      {!mobile && (
        <>
          <Updates />
          <h3>桌面小组件</h3>
          {widgets}
          <hr />
        </>
      )}
      <h3>本机数据</h3>
      {legacy && (
        <button
          className="blue"
          onClick={() => {
            if (
              confirm(
                "确认将旧版个人清单合并至当前账号 " +
                  state.user +
                  "？同步后将上传到当前服务器。",
              )
            )
              void importLocal()
                .then(() => setLegacy(false))
                .catch((e) => fail(String(e)));
          }}
        >
          导入旧版个人清单
        </button>
      )}
      {mobile ? (
        <p>
          清单保存在此浏览器中。清除网站数据前请先同步。可从浏览器菜单选择「添加到主屏幕」。
        </p>
      ) : (
        <p>云端与本机文件均为明文。退出登录后本机清单仍按账号分别保留。</p>
      )}
      {state.items.some((r) => r.demo) && (
        <button
          className="danger"
          onClick={() => {
            if (confirm("清除所有未编辑的示例任务？"))
              save(state.items.filter((r) => !r.demo));
          }}
        >
          清除示例任务
        </button>
      )}
      {!mobile && (
        <p>
          {modKey} + K 搜索　 {modKey} + N 新建任务　 Esc 返回
        </p>
      )}
    </>
  );
}
export function Dialog({
  children,
  close,
}: {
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
      <section className="dialog" role="dialog" aria-modal="true">
        <button className="icon close" title="关闭" onClick={close}>
          <X />
        </button>
        {children}
      </section>
    </div>
  );
}
