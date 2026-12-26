import { mobile } from "../mobile/mobile";
import { TimeField } from "./TimeField";
import { useEffect, useRef, useState } from "react";
import {
  AudioLines,
  FileAudio,
  FileText,
  Mic,
  Plus,
  Send,
  Settings2,
  Sparkles,
  Square,
  X,
} from "lucide-react";
import { dateKey, labels, make, type Item } from "./model";
import { isTeam, parseQuick, repeatNames } from "./rules";
import { get, save } from "./store";
import "./assistant.css";
import { microphone, microphoneError } from "./microphone";

import {
  sceneAI,
  limit,
  decodeReply,
  transcribeFile,
  startRecorder,
  recordingFile,
} from "./assistantApi";
const speech = {
  name: "硅基流动",
  url: "https://api.siliconflow.cn/v1",
  model: "Qwen/Qwen3-8B",
};
const speechModel = "FunAudioLLM/SenseVoiceSmall";
const isASR = (s: string) =>
  /sensevoice|telespeech|whisper|transcri|(?:^|[-/])asr/i.test(s);
const isText = (s: string) =>
  !isASR(s) &&
  !/embed|rerank|tts|speech|audio|whisper|image|video|vision|diffusion|flux|ocr|stable-|bge-|cosyvoice/i.test(
    s,
  );

const providers = [
  {
    name: "DeepSeek",
    url: "https://api.deepseek.com",
    model: "deepseek-flash",
  },
  {
    name: "智谱 GLM",
    url: "https://open.bigmodel.cn/api/paas/v4",
    model: "glm-4.7-flash",
  },
  {
    name: "月之暗面 Kimi",
    url: "https://api.moonshot.cn/v1",
    model: "kimi-k3.1-pro",
  },
  speech,
];
const modes = [
  [
    "plan",
    "AI 助手",
    Sparkles,
    "帮我把准备下周的产品评审拆成几项任务，安排在三个工作日内。",
  ],
  [
    "tasks",
    "语音添加",
    Mic,
    "录音或输入待办事项。例如，明天下午 3 点提交报价。",
  ],
  [
    "summary",
    "录音总结",
    AudioLines,
    "录制讨论、导入音频或粘贴文字，提取结论与待办事项。",
  ],
] as const;
function Recording({
  busy,
  send,
  report,
  hasAudio,
}: {
  busy: boolean;
  send: (file: File) => void;
  report: (error: string) => void;
  hasAudio: boolean;
}) {
  const [clip, setClip] = useState<File>();
  const [url, setUrl] = useState("");
  const [recording, setRecording] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [waiting, setWaiting] = useState(false);
  const recorder = useRef<ReturnType<typeof startRecorder> | null>(null);
  const alive = useRef(false);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      const m = recorder.current;
      if (m && m.state !== "inactive") m.stop();
      m?.stream.getTracks().forEach((t) => t.stop());
    };
  }, []);
  useEffect(() => {
    const url = clip ? URL.createObjectURL(clip) : "";
    setUrl(url);
    return () => {
      if (url) URL.revokeObjectURL(url);
    };
  }, [clip]);
  useEffect(() => {
    if (!recording) return;
    const timer = setInterval(() => setSeconds((t) => t + 1), 1000);
    return () => clearInterval(timer);
  }, [recording]);
  function choose(file: File) {
    if (
      !/\.(mp3|mp4|m4a|wav|webm|ogg|flac)$/i.test(file.name) ||
      !file.size ||
      file.size > limit
    ) {
      report("请选择 20 MiB 以内的 MP3、M4A、MP4、WAV、WebM、OGG 或 FLAC 音频");
      return;
    }
    report("");
    setClip(file);
  }
  async function start() {
    if (recording) {
      recorder.current?.stop();
      return;
    }
    setWaiting(true);
    report("");
    let stream: MediaStream | undefined;
    try {
      stream = await microphone(() => alive.current);
      if (!alive.current) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      const media = startRecorder(stream);
      recorder.current = media;
      const parts: Blob[] = [];
      let bytes = 0,
        failed = false;
      media.ondataavailable = (e: { data: Blob }) => {
        if (!e.data.size) return;
        bytes += e.data.size;
        if (bytes <= limit) parts.push(e.data);
        else if (media.state === "recording") media.stop();
      };
      media.onerror = () => {
        failed = true;
        report("录音中断，请重新录制或导入文件");
      };
      media.onstop = () => {
        media.stream.getTracks().forEach((t) => t.stop());
        recorder.current = null;
        if (!alive.current) return;
        setRecording(false);
        if (!failed) {
          if (!parts.length) return report("未采集到音频，请重新录音。");
          choose(recordingFile(parts, media));
          if (bytes > limit)
            report("达到录音大小上限，已保留前 20 MiB 以内的片段");
        }
      };
      setSeconds(0);
      setRecording(true);
    } catch (error) {
      stream?.getTracks().forEach((t) => t.stop());
      recorder.current = null;
      if (alive.current) report(microphoneError(error));
    } finally {
      setWaiting(false);
    }
  }
  return (
    <div className="ai-record">
      <div className="ai-line">
        <button
          className={recording ? "danger" : "blue"}
          disabled={(busy && !recording) || waiting || !!clip}
          onClick={start}
        >
          {recording ? (
            <>
              <Square />
              停止录音 · {Math.floor(seconds / 60)}分{seconds % 60}秒
            </>
          ) : (
            <>
              <Mic />
              {waiting ? "等待麦克风" : "开始录音"}
            </>
          )}
        </button>
        <label className="ai-file">
          <FileAudio />
          导入音频
          <input
            type="file"
            accept=".mp3,.m4a,.mp4,.wav,.webm,.ogg,.flac"
            disabled={busy || waiting || recording || !!clip}
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) choose(file);
              e.target.value = "";
            }}
          />
        </label>
        <small>
          {recording ? "正在录音，离开页面会丢弃录音" : "上限 20 MiB"}
        </small>
      </div>
      {clip && (
        <>
          <div className="ai-line">
            <audio controls src={url} aria-label="录音预览" />
            <button
              className="icon"
              disabled={busy}
              title="移除录音"
              onClick={() => setClip(undefined)}
            >
              <X />
            </button>
          </div>
          <div className="ai-line">
            <button
              className="primary"
              disabled={busy || !hasAudio}
              onClick={() => send(clip)}
            >
              发送音频并转写
            </button>
            <small>
              {hasAudio ? "转写结果会追加到输入框" : "请先设置转写模型"}
            </small>
          </div>
        </>
      )}
    </div>
  );
}

export function Assistant({
  open,
  voiceSetup = false,
}: {
  open: (id: string) => void;
  voiceSetup?: boolean;
}) {
  const [mode, setMode] = useState<(typeof modes)[number][0]>("plan");
  const ai = sceneAI(mode);
  const voice = mode !== "plan";
  const recommended = voice ? speech : providers[0];
  const recommendedModel = (p: typeof speech) =>
    p === speech && mode === "summary" ? "Qwen/Qwen3-32B" : p.model;
  const setupDone = useRef(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const [settings, setSettings] = useState(false);
  const [loadingConfig, setLoadingConfig] = useState(true);
  const [config, setConfig] = useState(["", "", ""]);
  const [form, setForm] = useState(["", "", "", ""]);
  const [providerURL, setProviderURL] = useState("");
  const provider = providers.find((p) => p.url === providerURL);
  const [message, setMessage] = useState("");
  const [answer, setAnswer] = useState("");
  const [tasks, setTasks] = useState<Item[]>([]);
  const [busy, setBusy] = useState("");
  const [error, report] = useState("");
  const [saved, setSaved] = useState("");
  const [base, chat, audio] = config;
  const [models, setModels] = useState<string[]>([]);
  const [modelStatus, setModelStatus] = useState("");
  const query = useRef(0);
  const localConfig = config[4] === "local" && !!base;
  const edited = useRef(false);
  const [syncError, setSyncError] = useState("");
  const reuseKey =
    config[5] !== "empty" &&
    !!base &&
    form[0].trim() === base &&
    !form[3].trim();
  const textLabel =
    mode === "plan" ? "对话模型" : mode === "tasks" ? "提取模型" : "总结模型";
  function selectProvider(url: string, values = config) {
    const p = providers.find((p) => p.url === url);
    const same = p && p.url === values[0];
    setProviderURL(url);
    setForm(
      p
        ? [
            p.url,
            same && values[1] && (!voice || values[2])
              ? values[1]
              : recommendedModel(p),
            voice && p === speech
              ? (same && values[2] && isASR(values[2]) && values[2]) ||
                speechModel
              : "",
            "",
          ]
        : [...values.slice(0, 3), ""],
    );
    setModelStatus("");
    setModels([]);
    query.current++;
    report("");
  }
  function openSettings(values = config) {
    edited.current = false;
    setSyncError("");
    const p = providers.find((p) => p.url === values[0]);
    const usable = voice ? !!values[2] && (!p || p === speech) : !!values[1];
    selectProvider(usable ? (p?.url ?? "") : recommended.url, values);
    setSettings(true);
  }
  function reloadSettings() {
    if (!ai || busy || loadingConfig) return;
    void run("读取中", async () => {
      const values = await ai.AISettings();
      setConfig(values);
      openSettings(values);
    });
  }
  function dismiss() {
    if (busy) return;
    query.current++;
    setForm(["", "", "", ""]);
    setSettings(false);
    edited.current = false;
    report("");
  }
  useEffect(() => {
    if (!settings) return;
    const el = dialog.current!;
    el.showModal();
    return () => el.close();
  }, [settings]);

  async function refreshModels(url: string, key: string) {
    if (!ai) return;
    const current = ++query.current;
    setModelStatus("正在获取模型列表…");
    try {
      const rows = await ai.AIModels(url, key);
      if (current !== query.current) return;
      setModels(rows);
      setModelStatus("已获取 " + rows.length + " 个模型，已按用途筛选。");
    } catch (e) {
      if (current === query.current)
        setModelStatus(String(e) + "，已保留当前模型。");
    }
  }
  useEffect(() => {
    setModels([]);
    setModelStatus("");
    if (
      settings &&
      providerURL &&
      providerURL === base &&
      config[5] !== "empty"
    )
      void refreshModels(base, "");
    return () => {
      query.current++;
    };
  }, [settings, providerURL, base, audio, config[3]]);
  // Android can resume a suspended WebView without a focus event. Re-read
  // the account profile, but never replace an in-progress form or key.
  useEffect(() => {
    if (!mobile || !ai || busy || loadingConfig) return;
    let generation = 0;
    const service = ai;
    async function refresh() {
      if (document.hidden || (settings && edited.current)) return;
      const current = ++generation;
      try {
        const values = await service.AISettings();
        if (generation !== current || (settings && edited.current)) return;
        setSyncError("");
        if (
          values.length === config.length &&
          values.every((v, i) => config[i] === v)
        )
          return;
        setConfig(values);
        if (settings) openSettings(values);
      } catch {
        if (generation === current)
          setSyncError("模型配置同步失败，请检查网络后重新打开模型设置。");
      }
    }
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("online", refresh);
    return () => {
      generation++;
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener("online", refresh);
    };
  }, [settings, mode, busy, loadingConfig, config]);
  useEffect(() => {
    let active = true;
    if (voiceSetup && !setupDone.current && mode === "plan") {
      setMode("tasks");
      return;
    }
    setSyncError("");
    setConfig(["", "", ""]);
    setLoadingConfig(!!ai);
    ai?.AISettings()
      .then((values) => {
        if (!active) return;
        setConfig(values);
        if (voiceSetup && !setupDone.current) {
          setupDone.current = true;
          openSettings(values);
        }
      })
      .catch((e) => {
        if (active) report(String(e));
      })
      .finally(() => {
        if (active) setLoadingConfig(false);
      });
    return () => {
      active = false;
    };
  }, [mode, voiceSetup]);

  async function run(label: string, work: () => Promise<void>) {
    setBusy(label);
    report("");
    try {
      await work();
    } catch (e) {
      report(String(e));
    } finally {
      setBusy("");
    }
  }
  function configure(clear = false) {
    if (!ai) return;
    if (
      clear &&
      !window.confirm("清除此场景的模型配置和 API Key？其他设备也将同步清除。")
    )
      return;
    const [url, chat, audio, key] = form.map((v) => v.trim());
    if (!clear && provider && !key && !reuseKey) {
      report("请填写 " + provider.name + " 的 API Key");
      return;
    }
    if (
      !clear &&
      (!chat || !isText(chat) || (voice && !audio) || (audio && chat === audio))
    ) {
      report(
        voice ? "请选择不同的转写模型和" + textLabel : "请填写可用的对话模型",
      );
      return;
    }
    if (!clear && !url) {
      report("请填写服务地址");
      return;
    }
    void run("保存中", async () => {
      if (clear) await ai.SetAI("", "", "", "", false, config[3]);
      else await ai.SetAI(url, chat, audio, key, reuseKey, config[3]);
      setConfig(await ai.AISettings());
      setForm(["", "", "", ""]);
      setSettings(false);
    });
  }
  function ask() {
    if (!ai) return;
    void run("正在生成", async () => {
      const reply = decodeReply(await ai.AskAI(base, mode, message));
      setAnswer(reply.answer);
      setTasks(reply.tasks);
      setSaved("");
    });
  }
  function transcribe(clip: File) {
    if (!ai) return;
    void run("正在转写", async () => {
      const transcript = await transcribeFile(base, clip, mode);
      setMessage((m) => [m, transcript].filter(Boolean).join("\n"));
    });
  }
  function local() {
    const lines = message
      .split(/[\n；;。]+/)
      .map((t) => t.trim())
      .filter(Boolean);
    if (lines.length > 50) {
      report("本地拆分每次最多 50 项，请分批处理");
      return;
    }
    const rows = lines.map((line) => {
      const { title, ...fields } = parseQuick(line, "", 0);
      return make("task", title, { ...fields, list: "inbox" });
    });
    setTasks(rows);
    report(rows.length ? "" : "请先输入待办事项");
  }
  function appendToday() {
    const rows = get().items.filter(
      (t) =>
        t.kind === "task" &&
        !t.isNote &&
        !t.deleted &&
        !t.trash &&
        !t.done &&
        !isTeam(t) &&
        t.date === dateKey(),
    );
    if (!rows.length) {
      report("今天暂无个人待办");
      return;
    }
    report("");
    setMessage((m) =>
      [
        m,
        "今日待办",
        ...rows.map((t) =>
          [t.time, t.title, labels[t.priority || 0]].filter(Boolean).join(" "),
        ),
      ]
        .filter(Boolean)
        .join("\n"),
    );
  }
  function commit(rows: Item[]) {
    save([...rows, ...get().items]);
    open(rows[0].id);
  }
  function patch(i: number, p: Partial<Item>) {
    setTasks(tasks.map((t, n) => (n === i ? { ...t, ...p } : t)));
  }
  const current = modes.find((m) => m[0] === mode)!;
  return (
    <section className="bear-ai">
      <div className="ai-line ai-tabs">
        {modes.map(([value, label, Icon]) => (
          <button
            aria-pressed={mode === value}
            key={value}
            disabled={!!busy}
            onClick={() => {
              setMode(value);
              report("");
            }}
          >
            <Icon />
            {label}
          </button>
        ))}
        <span className="grow" />
        <button
          disabled={!!busy || loadingConfig}
          className="ai-config"
          aria-expanded={settings}
          aria-haspopup="dialog"
          onClick={reloadSettings}
        >
          <Settings2 />
          模型设置
        </button>
      </div>
      {settings && (
        <dialog
          ref={dialog}
          className="ai-dialog"
          aria-labelledby="ai-title"
          onCancel={(e) => {
            e.preventDefault();
            dismiss();
          }}
          onKeyDown={(e) => e.stopPropagation()}
        >
          <div
            className="ai-settings"
            onChangeCapture={() => {
              edited.current = true;
            }}
          >
            <div className="ai-line">
              <h2 id="ai-title">{current[1]} · 模型设置</h2>
              <span className="grow" />
              <button
                className="icon"
                aria-label="关闭模型设置"
                onClick={dismiss}
                disabled={!!busy}
              >
                <X />
              </button>
            </div>
            <div className="ai-recommend">
              <strong>
                <Sparkles size={16} />
                推荐方案 · {recommended.name}
              </strong>
              <p>
                {mode === "plan"
                  ? "用对话模型回答问题、拆解计划。只需填写服务商的 API Key。"
                  : mode === "tasks"
                    ? "先用 SenseVoice 转写语音，再用 Qwen3-8B 提取任务、日期和优先级。"
                    : "先用 SenseVoice 转写录音，再用 Qwen3-32B 整理讨论结论和待办。"}
              </p>
              {(provider !== recommended ||
                form[1] !== recommendedModel(recommended) ||
                (voice && form[2] !== speechModel)) && (
                <button
                  className="blue"
                  onClick={() => {
                    edited.current = true;
                    setForm([
                      recommended.url,
                      recommendedModel(recommended),
                      voice ? speechModel : "",
                      provider === recommended ? form[3] : "",
                    ]);
                    setProviderURL(recommended.url);
                    report("");
                  }}
                >
                  使用推荐方案
                </button>
              )}
            </div>
            <label>
              服务商
              <select
                value={providerURL}
                disabled={!!busy || !ai}
                onChange={(e) => selectProvider(e.target.value)}
              >
                {providers
                  .filter((p) => !voice || p === speech)
                  .map((p) => (
                    <option key={p.url} value={p.url}>
                      {p.name}
                    </option>
                  ))}
                <option value="">自定义兼容接口</option>
              </select>
            </label>
            {voice && provider === speech && (
              <label>
                转写模型
                <select
                  value={form[2]}
                  onChange={(e) =>
                    setForm([form[0], form[1], e.target.value, form[3]])
                  }
                >
                  {[...new Set([form[2], speechModel, ...models.filter(isASR)])]
                    .filter(Boolean)
                    .map((id) => (
                      <option key={id} value={id} title={id}>
                        {id === speechModel ? "SenseVoiceSmall（推荐）" : id}
                      </option>
                    ))}
                </select>
              </label>
            )}
            {provider && (
              <label>
                {textLabel}
                <select
                  disabled={!!busy || !ai}
                  value={form[1]}
                  onChange={(e) =>
                    setForm([provider.url, e.target.value, form[2], form[3]])
                  }
                >
                  {[
                    ...new Set([
                      recommendedModel(provider),
                      form[1],
                      ...models.filter(isText),
                    ]),
                  ].map((id) => (
                    <option key={id} value={id}>
                      {id}
                      {id === recommendedModel(provider) ? "（推荐）" : ""}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <p>
              {provider
                ? reuseKey
                  ? ""
                  : voice
                    ? "同一个 API Key 用于转写和文字处理。"
                    : "填写所选服务商的 API Key。"
                : "请填写兼容 Chat Completions 的接口" +
                  (voice ? "，并确保支持 Audio Transcriptions。" : "。")}
              {localConfig
                ? "检测到本机旧配置。点击「保存并同步」后，配置和 API Key 才会加密上传。"
                : "配置和密钥加密保存，同一账号可跨设备使用。"}
              Cloud 托管密钥，可解密配置。
              {base && form[0].trim() !== base && "保存将替换此场景的配置。"}
            </p>
            {config[4] === "cloud" && (
              <small role="status" className="ai-key-status">
                {syncError ||
                  (reuseKey
                    ? "API Key 已从云端同步，留空即可使用。"
                    : !base
                      ? "当前场景暂无云端配置。旧版用户请在原设备打开相同场景，选择「保存并同步」。"
                      : form[0].trim() !== base
                        ? "所选服务商与已同步的配置不同，请单独填写密钥。"
                        : form[3].trim()
                          ? "保存后将同步新密钥。"
                          : "云端配置未包含 API Key。")}
              </small>
            )}
            {["服务地址", textLabel, "转写模型", "API Key"].map((label, i) =>
              (provider && i < 3) || (!voice && i === 2) ? null : (
                <label key={label}>
                  {label}
                  <input
                    type={i === 3 ? "password" : "text"}
                    autoComplete="off"
                    disabled={!!busy || !ai}
                    value={form[i]}
                    placeholder={
                      [
                        "https://example.com/v1",
                        "生成回复、提取任务",
                        "语音转文字",
                        reuseKey
                          ? config[4] === "cloud"
                            ? syncError
                              ? "请重新同步"
                              : "••••••••  已同步"
                            : "已保存，留空沿用原密钥"
                          : "输入服务商的 API Key",
                      ][i]
                    }
                    onChange={(e) => {
                      if (i === 3 || i === 0) {
                        query.current++;
                        setModels([]);
                        setModelStatus("");
                      }
                      setForm(
                        form.map((v, n) =>
                          n === 3 && i === 0
                            ? ""
                            : n === i
                              ? e.target.value
                              : v,
                        ),
                      );
                    }}
                  />
                </label>
              ),
            )}
            {provider && (
              <div className="ai-line">
                <button
                  disabled={
                    !ai ||
                    !!busy ||
                    (!reuseKey && !form[3].trim()) ||
                    modelStatus === "正在获取模型列表…"
                  }
                  onClick={() => refreshModels(provider.url, form[3].trim())}
                >
                  刷新模型
                </button>
                <small role="status">
                  {modelStatus ||
                    "重新打开设置时自动从 " +
                      new URL(provider.url).hostname +
                      " 获取模型列表。"}
                </small>
              </div>
            )}
            {error && (
              <p className="danger" role="alert">
                {error}
              </p>
            )}
            <div className="ai-line ai-save">
              <button
                className="primary"
                disabled={
                  !!busy ||
                  !ai ||
                  (!!provider &&
                    !form[3].trim() &&
                    (!reuseKey ||
                      (!localConfig && chat === form[1] && audio === form[2])))
                }
                onClick={() => configure()}
              >
                {localConfig ? "保存并同步" : "保存设置"}
              </button>
              {base && (
                <button
                  className="danger"
                  disabled={!!busy}
                  onClick={() => configure(true)}
                >
                  清除配置和密钥
                </button>
              )}
            </div>
          </div>
        </dialog>
      )}
      {!settings && syncError && <small role="alert">{syncError}</small>}
      {voice && !audio && (
        <button
          className="ai-guide"
          disabled={loadingConfig}
          onClick={reloadSettings}
        >
          <Mic size={17} />
          配置语音转写和{mode === "tasks" ? "待办提取" : "录音总结"}
          <span className="grow" />
          选择推荐模型
        </button>
      )}
      <div className="ai-compose">
        {mode !== "plan" && (
          <Recording
            busy={!!busy}
            send={transcribe}
            report={report}
            hasAudio={!!audio}
          />
        )}
        <textarea
          aria-label="输入内容"
          disabled={!!busy}
          placeholder={current[3]}
          value={message}
          onChange={(e) => setMessage(e.target.value)}
        />
        <div className="ai-line">
          {mode === "plan" && (
            <button onClick={appendToday} disabled={!!busy}>
              <Plus />
              插入今日待办
            </button>
          )}
          <button onClick={local} disabled={!message.trim() || !!busy}>
            本地拆分任务
          </button>
          <span className="grow" />
          <button
            className="primary"
            disabled={!chat || !message.trim() || !!busy}
            onClick={ask}
          >
            <Send />
            {mode === "summary"
              ? "发送文字并总结"
              : mode === "tasks"
                ? "发送文字并提取"
                : "发送给助手"}
          </button>
        </div>
      </div>
      <small>
        {base
          ? "点击发送会将相应的音频或输入框全文交给 " +
            base +
            "。本地拆分不会发送内容。"
          : ai
            ? "尚未配置模型。可先按行输入待办，使用本地拆分。"
            : "浏览器预览仅支持本地拆分，请在桌面端配置模型。"}
      </small>
      {busy && (
        <p role="status" className="blue">
          {busy}…
        </p>
      )}
      {error && !settings && (
        <p role="alert" className="danger">
          {error}
        </p>
      )}
      {answer && (
        <div className="ai-answer">
          <div className="ai-line">
            <Sparkles className="blue" />
            <b>助手回复</b>
            <span className="grow" />
            <button
              disabled={!!busy || !!saved}
              onClick={() => {
                const note = make("task", "助手笔记 · " + dateKey(), {
                  isNote: true,
                  list: "inbox",
                  note: answer,
                });
                commit([note]);
                setSaved(note.id);
              }}
            >
              <FileText />
              {saved ? "已存为笔记" : "存为笔记"}
            </button>
          </div>
          <textarea
            aria-label="助手回复"
            value={answer}
            disabled={!!busy}
            onChange={(e) => {
              setAnswer(e.target.value);
              setSaved("");
            }}
          />
        </div>
      )}
      {!!tasks.length && (
        <div className="ai-drafts">
          <div className="ai-line">
            <b>待确认任务 · {tasks.length}</b>
            <span className="grow" />
            <button
              className="primary"
              disabled={
                !!busy ||
                tasks.some(
                  (t) =>
                    !t.title.trim() ||
                    (!!t.time && !t.date) ||
                    (t.date && !/^\d{4}-\d\d-\d\d$/.test(t.date)),
                )
              }
              onClick={() => {
                commit(tasks.map((t) => ({ ...t, title: t.title.trim() })));
                setTasks([]);
              }}
            >
              加入收集箱
            </button>
          </div>
          {tasks.map((r, i) => (
            <div className="ai-line ai-row" key={r.id}>
              <input
                aria-label="任务标题"
                value={r.title}
                onChange={(e) => patch(i, { title: e.target.value })}
              />
              <input
                type="date"
                aria-label="日期"
                value={r.date || ""}
                max="9999-12-31"
                onChange={(e) =>
                  patch(i, {
                    date: e.target.value,
                    ...(!e.target.value ? { time: "", repeat: "" } : {}),
                  })
                }
              />
              <TimeField
                label="时间"
                value={r.time}
                disabled={!r.date}
                onChange={(time) => patch(i, { time })}
              />
              <select
                aria-label="优先级"
                value={r.priority || 0}
                onChange={(e) => patch(i, { priority: Number(e.target.value) })}
              >
                {labels.map((l, n) => (
                  <option key={l} value={n}>
                    {l}
                  </option>
                ))}
              </select>
              {r.tag && <small>#{r.tag}</small>}
              {r.repeat && <small>{repeatNames[r.repeat]}</small>}
              <button
                className="icon"
                title="移除草稿"
                onClick={() => setTasks(tasks.filter((t) => t.id !== r.id))}
              >
                <X />
              </button>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
