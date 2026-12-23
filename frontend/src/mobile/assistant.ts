import { requestAccount } from "../client/store";
import { dateKey } from "../client/model";

// Keep the key in memory only. Never write it into the synced profile or a URL.
type Profile = { base: string; chat: string; audio: string; key: string };
const profiles = new Map<string, Profile>();
export function clearAssistant() {
  profiles.clear();
}
function profile(mode: string): Profile {
  return (
    profiles.get(mode) ??
    profiles.get("plan") ?? { base: "", chat: "", audio: "", key: "" }
  );
}

function mobileService(scene: string) {
  function endpoint(raw: string) {
    const url = new URL(raw);
    if (
      url.protocol !== "https:" ||
      url.username ||
      url.password ||
      url.search ||
      url.hash
    )
      throw Error("请使用不带凭据、查询或片段的 HTTPS 地址");
    return url.href.replace(/\/+$/, "");
  }

  async function verifyAssistant() {
    const access = await requestAccount("", "member/access");
    if (access.allowed?.assistant !== true) throw Error("AI 助手需要 VIP");
  }
  async function request(
    base: string,
    path: string,
    body?: FormData | string,
    key = "",
  ) {
    await verifyAssistant();
    const saved = profile(scene);
    const url = endpoint(base);
    if (!key) {
      if (url !== saved.base) throw Error("服务商已变更，请重新配置");
      key = saved.key;
    }
    const headers = new Headers();
    if (key) headers.set("Authorization", "Bearer " + key);
    if (typeof body === "string")
      headers.set("Content-Type", "application/json");
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 90000);
    try {
      const res = await fetch(url + path, {
        method: body ? "POST" : "GET",
        headers,
        body,
        signal: ctrl.signal,
        redirect: "error",
        cache: "no-store",
        credentials: "omit",
        referrerPolicy: "no-referrer",
      });
      if (!res.ok)
        throw Error("服务商返回 " + res.status + "，请检查密钥和模型");
      return await res.json();
    } catch (e) {
      if (e instanceof TypeError)
        throw Error("无法连接服务商，请检查网络及接口是否支持浏览器跨域访问");
      throw e;
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    async AISettings() {
      const saved = profile(scene);
      return [saved.base, saved.chat, saved.audio];
    },
    async SetAI(
      base: string,
      chat: string,
      audio: string,
      key: string,
      reuse = false,
    ) {
      if (reuse) {
        const saved = profile(scene);
        if (base !== saved.base || !saved.key || key)
          throw Error("请重新填写 API Key");
        key = saved.key;
      }
      if (!base) {
        profiles.set(scene, { base: "", chat: "", audio: "", key: "" });
        return;
      }
      await verifyAssistant();
      if (!chat && !audio) throw Error("请填写对话模型或转写模型");
      profiles.set(scene, { base: endpoint(base), chat, audio, key });
    },
    async SetAIModel(base: string, chat: string) {
      await verifyAssistant();
      const saved = profile(scene);
      if (base !== saved.base || !chat) throw Error("请重新配置模型");
      profiles.set(scene, { ...saved, chat });
    },
    async AIModels(base: string, key: string): Promise<string[]> {
      const result = await request(base, "/models", undefined, key);
      if (!Array.isArray(result?.data)) throw Error("未能获取模型");
      return result.data
        .map((model: { id?: string }) => model?.id)
        .filter(
          (id: unknown) =>
            typeof id === "string" && id.length > 0 && id.length < 200,
        )
        .slice(0, 500);
    },
    async AskAI(base: string, mode: string, text: string): Promise<string> {
      const saved = profile(scene);
      if (
        !saved.chat ||
        saved.base !== base ||
        !text.trim() ||
        new TextEncoder().encode(text).length > 200000
      )
        throw Error("请检查对话模型和输入长度");
      const instruction =
        mode === "tasks"
          ? "一件事一条待办，保留明确的日期、时间和优先级。"
          : mode === "summary"
            ? "总结重点并提取明确的待办。"
            : "回答提问，仅在要求时拆分任务。";
      const system =
        instruction +
        "今天是" +
        dateKey() +
        '。只返回 JSON {"answer":"中文回复","tasks":[{"title":"事项","date":"YYYY-MM-DD","time":"HH:mm","priority":0}]}，未指定的日期、时间留空，优先级 0 至 3，3 最高。无任务时返回空数组，最多 50 项。';
      const result = await request(
        base,
        "/chat/completions",
        JSON.stringify({
          model: saved.chat,
          messages: [
            { role: "system", content: system },
            { role: "user", content: text },
          ],
        }),
      );
      const content = result?.choices?.[0]?.message?.content;
      if (typeof content !== "string" || !content.trim())
        throw Error("未收到模型回复");
      return content;
    },
    async transcribe(base: string, file: File): Promise<string> {
      const saved = profile(scene);
      if (!saved.audio || saved.base !== base) throw Error("请检查转写模型");
      const body = new FormData();
      body.append("model", saved.audio);
      body.append("file", file, "recording." + file.name.split(".").pop());
      const result = await request(base, "/audio/transcriptions", body);
      if (typeof result?.text !== "string" || !result.text.trim())
        throw Error("未识别到语音");
      return result.text;
    },
  };
}
export const mobileAI = mobileService;
