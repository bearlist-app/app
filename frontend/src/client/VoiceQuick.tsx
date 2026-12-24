import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import {
  Mic,
  Sparkles,
  CalendarDays,
  Inbox,
  X,
  Pencil,
  Pause,
  Play,
  Square,
  RotateCcw,
  ShieldCheck,
  Plus,
  AudioLines,
  LoaderCircle,
  CircleCheck,
} from "lucide-react";
import {
  ai,
  createRecorder,
  decodeReply,
  limit,
  recordingFile,
  transcribeFile,
} from "./assistantApi";
import { make, dateKey, pretty, shift, change, type Item } from "./model";
import { get, save } from "./store";
import { FlagPick } from "./Editor";
import { TimeField } from "./TimeField";
import "./voiceQuick.css";

type Props = {
  title: string;
  date: string;
  priority: number;
  list: string;
  configure: () => void;
  restore: (text: string) => void;
  reset: () => void;
};
type Draft = { item: Item; selected: boolean; auto: boolean };
type Stage =
  | "closed"
  | "setup"
  | "waiting"
  | "record"
  | "sending"
  | "edit"
  | "thinking"
  | "review"
  | "error";
type Retry = "record" | "send" | "extract";
function stop(media: ReturnType<typeof createRecorder>) {
  media.onstop = null;
  if (media.state !== "inactive") media.stop();
  media.stream.getTracks().forEach((t) => t.stop());
}
export function VoiceQuick({
  title,
  date,
  priority,
  list,
  configure,
  restore,
  reset,
}: Props) {
  const [settings, setSettings] = useState<string[]>([]);
  const [base, chat, audio] = settings;
  const [stage, show] = useState<Stage>("closed");
  const [text, setText] = useState("");
  const [error, setError] = useState("");
  const [retry, setRetry] = useState<Retry>("record");
  const [seconds, setSeconds] = useState(0);
  const [paused, setPaused] = useState(false);
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [batch, setBatch] = useState<Item[]>([]);
  const [spoken, setSpoken] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const media = useRef<ReturnType<typeof createRecorder> | null>(null);
  const clip = useRef<File | null>(null);
  const generation = useRef(0);
  const finish = useRef<() => void>(() => {});
  const panel = useRef<HTMLDivElement>(null);
  const open = stage !== "closed";
  useEffect(() => {
    let version = 0;
    function reload() {
      const id = ++version;
      ai?.AISettings()
        .then((v) => {
          if (id === version) setSettings(v);
        })
        .catch(() => {
          if (id === version) setSettings([]);
        });
    }
    function resume() {
      if (!document.hidden) reload();
    }
    reload();
    document.addEventListener("visibilitychange", resume);
    window.addEventListener("focus", reload);
    window.addEventListener("online", reload);
    return () => {
      version++;
      document.removeEventListener("visibilitychange", resume);
      window.removeEventListener("focus", reload);
      window.removeEventListener("online", reload);
      discard();
    };
  }, []);
  useEffect(() => {
    if (!batch.length) return;
    const timer = setTimeout(() => setBatch([]), 8000);
    return () => clearTimeout(timer);
  }, [batch]);
  useEffect(() => {
    if (stage !== "record" || paused) return;
    const tick = setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => clearInterval(tick);
  }, [stage, paused]);
  useEffect(() => {
    if (!open) return;
    const box = panel.current!;
    function position() {
      const rect = trigger.current?.closest("form")?.getBoundingClientRect();
      if (!rect) return;
      box.style.setProperty(
        "--vq-top",
        Math.min(rect.bottom + 9, Math.max(12, innerHeight - 325)) + "px",
      );
      box.style.setProperty(
        "--vq-right",
        Math.max(12, innerWidth - rect.right) + "px",
      );
    }
    position();
    window.addEventListener("resize", position);
    return () => window.removeEventListener("resize", position);
  }, [open]);
  useEffect(() => {
    if (open) {
      const box = panel.current!;
      box.scrollTop = 0;
      if (!box.querySelector(":focus")) box.focus({ preventScroll: true });
    }
  }, [stage, open]);
  function discard() {
    generation.current++;
    finish.current = () => {};
    if (media.current) stop(media.current);
    media.current = null;
    clip.current = null;
  }
  function close(keep = true) {
    discard();
    if (keep && text) restore(text);
    setText("");
    setDrafts([]);
    show("closed");
    trigger.current?.focus({ preventScroll: true });
  }
  function fail(message: string, next: Retry) {
    setRetry(next);
    setError(message);
    show("error");
  }
  async function record() {
    if (!audio) return show("setup");
    discard();
    const id = generation.current;
    setSeconds(0);
    setPaused(false);
    show("waiting");
    let stream: MediaStream | undefined;
    try {
      if (
        !navigator.mediaDevices?.getUserMedia ||
        (!window.MediaRecorder && !window.AudioContext)
      )
        return fail("当前环境不支持录音，请改用文字输入。", "record");
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (id !== generation.current) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      const recorder = createRecorder(stream);
      media.current = recorder;
      const parts: Blob[] = [];
      let size = 0;
      const interrupt = (message: string) => {
        if (id !== generation.current) return;
        discard();
        fail(message, "record");
      };
      recorder.ondataavailable = (e: { data: Blob }) => {
        size += e.data.size;
        if (size > limit) interrupt("录音超过 20 MiB，请分段录制。");
        else if (e.data.size) parts.push(e.data);
      };
      recorder.onerror = () => interrupt("录音中断，请重新录音。");
      // Unrequested stops (e.g. revoked permission) must never send audio.
      recorder.onstop = () => interrupt("录音已中断，未发送音频。");
      recorder.start(1000);
      show("record");
      finish.current = () => {
        if (recorder.state === "inactive") return;
        show("sending");
        recorder.onstop = () => {
          recorder.stream.getTracks().forEach((t) => t.stop());
          if (id !== generation.current) return;
          media.current = null;
          finish.current = () => {};
          if (!size) return fail("没有听清，请靠近麦克风再试。", "record");
          clip.current = recordingFile(parts, recorder);
          void send();
        };
        recorder.stop();
      };
    } catch (e) {
      stream?.getTracks().forEach((t) => t.stop());
      if (id === generation.current)
        fail(
          e instanceof DOMException && e.name === "NotAllowedError"
            ? "请在系统或浏览器设置中允许麦克风访问。"
            : "无法启动录音，请检查麦克风或改用文字输入。",
          "record",
        );
    }
  }

  useEffect(() => {
    if (stage !== "record") return;
    function suspend() {
      if (document.hidden && media.current?.state === "recording") {
        media.current.pause();
        setPaused(true);
      }
    }
    document.addEventListener("visibilitychange", suspend);
    return () => document.removeEventListener("visibilitychange", suspend);
  }, [stage]);
  function pause() {
    const rec = media.current;
    if (rec?.state === "paused") {
      rec.resume();
      setPaused(false);
    } else if (rec?.state === "recording") {
      rec.pause();
      setPaused(true);
    }
  }
  async function send() {
    if (!clip.current) return;
    const id = ++generation.current;
    show("sending");
    try {
      const result = await transcribeFile(base, clip.current);
      if (id !== generation.current) return;
      if (!result.trim()) throw Error("未识别到语音");
      clip.current = null;
      setText([title.trim(), result.trim()].filter(Boolean).join("。"));
      setSpoken(true);
      show("edit");
    } catch (e) {
      if (id !== generation.current) return;
      if (String(e).includes("未识别到语音"))
        fail("没有听清，请靠近麦克风再试。", "record");
      else fail("语音转写失败，请检查网络和转写模型。", "send");
    }
  }
  async function extract() {
    if (!ai || !chat || !text.trim()) return;
    const id = ++generation.current;
    show("thinking");
    try {
      const result = decodeReply(await ai.AskAI(base, "tasks", text), {
        list,
        date,
        priority,
      });
      if (id !== generation.current) return;
      if (!result.tasks.length)
        return fail("没有识别到待办，请调整原文再试。", "extract");
      setDrafts(
        result.tasks.map((item) => ({
          item,
          selected: true,
          auto: result.undated.has(item.id),
        })),
      );
      show("review");
    } catch {
      if (id === generation.current)
        fail("提取失败，原文已保留。请检查网络和模型设置。", "extract");
    }
  }
  function patch(index: number, fields: Partial<Item>) {
    setDrafts((all) =>
      all.map((d, i) =>
        i === index
          ? {
              ...d,
              item: { ...d.item, ...fields },
              auto: d.auto && fields.date === undefined,
            }
          : d,
      ),
    );
  }
  function commit(rows: Item[]) {
    const items = rows.map((t) => ({ ...t, title: t.title.trim() }));
    save([...items, ...get().items]);
    setBatch(items);
    reset();
    close(false);
  }
  function undo() {
    const ids = new Map(batch.map((t) => [t.id, t.rev]));
    save(
      get().items.map((item) =>
        ids.get(item.id) === item.rev && ids.has(item.id)
          ? change(item, { trash: true })
          : item,
      ),
    );
    setBatch([]);
  }
  if (!base || (!chat && !audio)) return null;
  const selected = drafts.filter((d) => d.selected);
  const busy =
    stage === "thinking" || stage === "sending" || stage === "waiting";
  const timer = [Math.floor(seconds / 60), seconds % 60]
    .map((v) => String(v).padStart(2, "0"))
    .join(":");
  const heading =
    stage === "review"
      ? "确认待办"
      : stage === "edit"
        ? spoken
          ? "转写结果"
          : "文字提单"
        : stage === "thinking" || (stage === "error" && retry === "extract")
          ? "AI 提单"
          : "语音输入";
  let host: string;
  try {
    host = new URL(base).host;
  } catch {
    return null;
  }
  function button(
    label: string,
    onClick: () => void,
    cls = "",
    icon?: ReactNode,
    disabled = false,
  ) {
    return (
      <button
        type="button"
        className={cls}
        disabled={disabled}
        onClick={onClick}
      >
        {icon}
        {label}
      </button>
    );
  }
  function type() {
    discard();
    setText(text || title);
    setSpoken(false);
    show("edit");
  }
  return (
    <>
      {chat && !!title.trim() && (
        <button
          type="button"
          className="vq-ai"
          title="AI 提单"
          aria-label="AI 提单"
          onClick={type}
        >
          <Sparkles size={16} />
          <span>AI 提单</span>
        </button>
      )}
      <button
        ref={trigger}
        className="icon vq-mic"
        type="button"
        title="语音输入"
        aria-label="语音输入"
        aria-expanded={open}
        onClick={record}
      >
        <Mic size={20} />
        <Sparkles size={11} />
      </button>
      {open &&
        createPortal(
          <div
            className="vq-layer"
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === "Escape") close();
              if (e.key === "Enter" && e.target instanceof HTMLInputElement)
                e.preventDefault();
              if (e.key === "Tab") {
                const controls = panel.current!.querySelectorAll<HTMLElement>(
                  "button:not(:disabled),input,textarea,select",
                );
                const first = controls[0],
                  last = controls[controls.length - 1];
                if (
                  e.shiftKey &&
                  (e.target === first || e.target === panel.current)
                ) {
                  e.preventDefault();
                  last?.focus();
                } else if (!e.shiftKey && e.target === last) {
                  e.preventDefault();
                  first?.focus();
                }
              }
            }}
          >
            <div
              className="vq-panel"
              role="dialog"
              aria-modal="true"
              aria-label={heading}
              tabIndex={-1}
              ref={panel}
            >
              <div className="vq-heading">
                <span>
                  {heading === "语音输入" ? (
                    <Mic />
                  ) : heading === "转写结果" ? (
                    <AudioLines />
                  ) : (
                    <Sparkles />
                  )}
                </span>
                <b className="grow">{heading}</b>
                {!busy && stage !== "record" && (
                  <button
                    type="button"
                    className="icon"
                    aria-label="关闭"
                    onClick={() => close()}
                  >
                    <X />
                  </button>
                )}
              </div>
              {busy && (
                <>
                  <div className="vq-info" role="status">
                    <LoaderCircle />
                    {stage === "waiting"
                      ? "等待麦克风授权…"
                      : stage === "thinking"
                        ? "正在提取任务…"
                        : "正在转写语音…"}
                  </div>
                  <div className="vq-actions">
                    {button("取消", () => {
                      discard();
                      if (text) show("edit");
                      else close();
                    })}
                  </div>
                </>
              )}
              {stage === "record" && (
                <>
                  <div className={paused ? "vq-paused" : ""}>
                    <div className="vq-live">
                      <i />
                      {paused ? "已暂停" : "正在录音"}
                      <b>{timer}</b>
                    </div>
                    <div className="vq-wave" aria-hidden>
                      {Array.from({ length: 62 }, (_, i) => (
                        <i
                          key={i}
                          style={{
                            height:
                              5 +
                              Math.sin((i * Math.PI) / 61) *
                                (12 + 45 * Math.sin(i * 0.24) ** 2) *
                                (0.45 + 0.55 * Math.cos(i * 8.45) ** 2),
                            animationDelay: -((i % 13) * 0.16) + "s",
                          }}
                        />
                      ))}
                    </div>
                  </div>
                  <small className="vq-privacy">
                    <ShieldCheck />
                    结束并转写时，音频将发送至 {host}
                  </small>
                  <div className="vq-actions">
                    {button(
                      "取消",
                      () => {
                        if (text) {
                          discard();
                          show("edit");
                        } else close();
                      },
                      "vq-text",
                    )}
                    <span className="grow" />
                    {button(
                      paused ? "继续" : "暂停",
                      pause,
                      "",
                      paused ? <Play /> : <Pause />,
                    )}
                    {button(
                      "结束并转写",
                      () => finish.current(),
                      "primary",
                      <Square />,
                    )}
                  </div>
                </>
              )}
              {stage === "edit" && (
                <>
                  <textarea
                    aria-label="编辑原文"
                    rows={3}
                    placeholder="输入或粘贴多项待办…"
                    value={text}
                    onChange={(e) => setText(e.target.value)}
                  />
                  {chat && (
                    <small className="vq-privacy">
                      <ShieldCheck />
                      点击 AI 提单，仅将上方文字发送至 {host}
                    </small>
                  )}
                  <div className="vq-actions">
                    {spoken && button("重录", record, "vq-text", <RotateCcw />)}
                    <span className="grow" />
                    {button(
                      "添加为一条",
                      () =>
                        commit([
                          make("task", text.trim(), {
                            list,
                            date: date || dateKey(),
                            priority,
                          }),
                        ]),
                      chat ? "" : "primary",
                      null,
                      !text.trim(),
                    )}
                    {chat &&
                      button(
                        "AI 提单",
                        extract,
                        "primary",
                        <Sparkles />,
                        !text.trim(),
                      )}
                  </div>
                </>
              )}
              {stage === "review" && (
                <>
                  <div className="vq-source">
                    <span className="grow">{text}</span>
                    <button
                      type="button"
                      aria-label="编辑原文"
                      onClick={() => show("edit")}
                    >
                      <Pencil />
                    </button>
                  </div>
                  <div className="vq-summary">
                    <span className="grow">
                      识别出 {drafts.length} 条待办，可直接修改
                    </span>
                    {button(
                      selected.length === drafts.length ? "取消全选" : "全选",
                      () =>
                        setDrafts(
                          drafts.map((d) => ({
                            ...d,
                            selected: selected.length !== drafts.length,
                          })),
                        ),
                    )}
                  </div>
                  {drafts.map(({ item, auto, selected }, i) => (
                    <div className="vq-row" key={item.id}>
                      <input
                        type="checkbox"
                        aria-label={"选择第 " + (i + 1) + " 条"}
                        checked={selected}
                        onChange={() =>
                          setDrafts(
                            drafts.map((d, n) =>
                              n === i ? { ...d, selected: !selected } : d,
                            ),
                          )
                        }
                      />
                      <div className="grow">
                        <input
                          className="vq-title"
                          aria-label={"任务标题 " + (i + 1)}
                          value={item.title}
                          placeholder="填写任务标题"
                          onChange={(e) => patch(i, { title: e.target.value })}
                        />
                        <div className="vq-fields">
                          <label className={"pick" + (auto ? " vq-auto" : "")}>
                            <CalendarDays />
                            {auto
                              ? "今天 · 默认"
                              : item.date === dateKey()
                                ? "今天"
                                : item.date === shift(dateKey(), 1)
                                  ? "明天"
                                  : pretty(item.date!)}
                            <input
                              type="date"
                              aria-label={"日期 " + (i + 1)}
                              max="9999-12-31"
                              value={item.date}
                              onChange={(e) => {
                                if (e.target.value && e.target.validity.valid)
                                  patch(i, { date: e.target.value });
                              }}
                            />
                          </label>
                          <TimeField
                            label={"时间 " + (i + 1)}
                            value={item.time}
                            placeholder="时间"
                            onChange={(time) => patch(i, { time })}
                          />
                        </div>
                      </div>
                      <FlagPick
                        value={item.priority}
                        set={(priority) => patch(i, { priority })}
                      />
                    </div>
                  ))}
                  <div className="vq-actions">
                    <span className="grow">
                      <Inbox />
                      {get().items.find((t) => t.id === list)?.title ||
                        "收集箱"}
                    </span>
                    {button(
                      "添加 " + selected.length + " 条任务",
                      () =>
                        commit(
                          selected.map((d) =>
                            d.auto ? { ...d.item, date: dateKey() } : d.item,
                          ),
                        ),
                      "primary",
                      <Plus />,
                      !selected.length ||
                        selected.some((d) => !d.item.title.trim()),
                    )}
                  </div>
                </>
              )}
              {stage === "error" && (
                <>
                  <div role="alert" className="vq-info">
                    {error}
                  </div>
                  <div className="vq-actions">
                    {retry === "extract"
                      ? button("返回原文", () => show("edit"))
                      : button("改用文字", type)}
                    {retry === "record"
                      ? button("重新录音", record, "primary")
                      : retry === "send"
                        ? button("重新转写", send, "primary")
                        : button("重新提取", extract, "primary")}
                  </div>
                </>
              )}
              {stage === "setup" && (
                <>
                  <div className="vq-info">
                    请在 AI 助手的模型设置中配置转写模型，或使用文字提单。
                  </div>
                  <div className="vq-actions">
                    {button("文字提单", type)}
                    {button("前往设置", configure, "primary")}
                  </div>
                </>
              )}
            </div>
          </div>,
          document.body,
        )}
      {!open &&
        batch.length > 0 &&
        createPortal(
          <div role="status" className="vq-toast">
            <CircleCheck />
            已添加 {batch.length} 条任务{button("撤销", undo)}
          </div>,
          document.body,
        )}
    </>
  );
}
