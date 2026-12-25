import { WavRecorder } from "./wavRecorder";
import { dateKey, day, make, type Item } from "./model";
import { mobile } from "../mobile/mobile";
import { mobileAI } from "../mobile/assistant";
type Bridge = {
  SyncedScene?(mode: string): Promise<string[]>;
  SaveSyncedScene?(
    mode: string,
    base: string,
    chat: string,
    audio: string,
    key: string,
    reuse: boolean,
    expected: string,
  ): Promise<void>;
  SceneSettings?(mode: string): Promise<string[]>;
  SceneModels?(mode: string, base: string, key: string): Promise<string[]>;
  SaveScene?(
    mode: string,
    base: string,
    chat: string,
    audio: string,
    key: string,
    reuse: boolean,
  ): Promise<void>;
  SceneTranscribe?(
    mode: string,
    base: string,
    ext: string,
    data: string,
  ): Promise<string>;
  AISettings(): Promise<string[]>;
  AIModels(url: string, key: string): Promise<string[]>;
  SetAIModel(url: string, model: string): Promise<void>;
  SetAI(url: string, chat: string, audio: string, key: string): Promise<void>;
  AskAI(url: string, mode: string, text: string): Promise<string>;
  TranscribeAI(url: string, ext: string, data: string): Promise<string>;
};
const desktop = (window as Window & { go?: { main: { App: Bridge } } }).go?.main
  .App;
export function sceneAI(mode: string) {
  if (mobile) return mobileAI(mode);
  if (!desktop) return undefined;
  return {
    AISettings: () =>
      desktop.SyncedScene?.(mode) ??
      desktop.SceneSettings?.(mode) ??
      desktop.AISettings(),
    AIModels: (url: string, key: string) =>
      desktop.SceneModels?.(mode, url, key) ?? desktop.AIModels(url, key),
    AskAI: (url: string, action: string, text: string) =>
      desktop.AskAI(url, action, text),
    SetAI: (
      url: string,
      chat: string,
      audio: string,
      key: string,
      reuse = false,
      expected = "",
    ) =>
      desktop.SaveSyncedScene?.(mode, url, chat, audio, key, reuse, expected) ??
      desktop.SaveScene?.(mode, url, chat, audio, key, reuse) ??
      (reuse
        ? desktop.SetAIModel(url, chat)
        : desktop.SetAI(url, chat, audio, key)),
  };
}
export const ai = sceneAI("tasks");
export async function transcribeFile(base: string, clip: File, mode = "tasks") {
  if (!clip.size || clip.size > limit)
    throw Error("录音为空或超过 20 MiB，请重新录制");
  if (mobile) return mobileAI(mode).transcribe(base, clip);
  if (!desktop) throw Error("无法使用语音服务");
  if (desktop.SceneTranscribe)
    return desktop.SceneTranscribe(
      mode,
      base,
      clip.name.split(".").pop()!.toLowerCase(),
      await encodeAudio(clip),
    );
  return desktop.TranscribeAI(
    base,
    clip.name.split(".").pop()!.toLowerCase(),
    await encodeAudio(clip),
  );
}
export function startRecorder(stream: MediaStream) {
  // Android WebViews can advertise a codec but reject it at construction/start.
  if (window.MediaRecorder) {
    for (const mimeType of ["audio/webm", "audio/mp4", "audio/ogg"]) {
      if (!MediaRecorder.isTypeSupported?.(mimeType)) continue;
      try {
        const recorder = new MediaRecorder(stream, { mimeType, audioBitsPerSecond: 64000 });
        recorder.start(1000);
        return recorder;
      } catch (error) {
        if (error instanceof DOMException && ["SecurityError", "NotAllowedError"].includes(error.name)) throw error;
      }
    }
  }
  if (!window.AudioContext) throw new DOMException("Audio", "NotSupportedError");
  const recorder = new WavRecorder(stream, limit);
  recorder.start(1000);
  return recorder;
}
export function recordingFile(
  parts: Blob[],
  media: ReturnType<typeof startRecorder>,
) {
  const mime = media.mimeType.split(";")[0];
  return new File(parts, "recording." + mime.slice(6), { type: mime });
}
export const limit = 20 * 1024 * 1024;

export function decodeReply(
  raw: string,
  defaults = { list: "inbox", date: "", priority: 0 },
) {
  const tasks: Item[] = [];
  const undated = new Set<string>();
  try {
    const data = JSON.parse(
      raw
        .trim()
        .replace(/^\x60{3}(?:json)?/i, "")
        .replace(/\x60{3}$/, ""),
    );
    if (Array.isArray(data?.tasks)) {
      for (const v of data.tasks.slice(0, 50)) {
        if (typeof v?.title !== "string" || !v.title.trim()) continue;
        const date =
          typeof v.date === "string" &&
          /^\d{4}-\d\d-\d\d$/.test(v.date) &&
          dateKey(day(v.date)) === v.date
            ? v.date
            : "";
        const time =
          typeof v.time === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(v.time)
            ? v.time
            : "";
        tasks.push(
          make("task", v.title.trim(), {
            list: defaults.list,
            date: date || defaults.date || dateKey(),
            time,
            priority: [1, 2, 3].includes(v.priority)
              ? v.priority
              : defaults.priority,
          }),
        );
        if (!date && !defaults.date) undated.add(tasks[tasks.length - 1].id);
      }
    }
    const answer = typeof data?.answer === "string" ? data.answer : "";
    if (answer || tasks.length) return { answer, tasks, undated };
  } catch {
    /* Keep plain-text replies readable when the model omits JSON. */
  }
  return { answer: raw, tasks: [], undated };
}

function encodeAudio(blob: Blob) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1]);
    reader.onerror = () => reject(Error("读取音频失败"));
    reader.readAsDataURL(blob);
  });
}
