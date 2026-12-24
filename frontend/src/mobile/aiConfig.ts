import { requestAccount } from "../client/store";

// Only ciphertext is uploaded. Profile and key material stay in memory during use.
export type Profile = {
  base: string;
  chat: string;
  audio: string;
  key: string;
};
let epoch = 0;
export function clearAssistant() {
  epoch++;
}
export const currentAIAccount = () => epoch;
export function checkAccount(expected: number) {
  if (expected !== epoch) throw Error("登录状态已变化，请重新打开 AI 助手");
}
type Envelope = { revision: number; key?: string; ciphertext?: string };
async function exchange(
  id: number,
  scene: string,
  action: string,
  revision = 0,
  ciphertext?: string,
): Promise<Envelope> {
  checkAccount(id);
  const value = await requestAccount("", "member/ai-config", {
    scene,
    action,
    revision,
    ciphertext,
  });
  checkAccount(id);
  if (!Number.isSafeInteger(value.revision) || value.revision < 0)
    throw Error("请更新同步服务后重试");
  return value;
}
function bytes(s: string) {
  return Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
}
async function importKey(v: Envelope) {
  if (!crypto.subtle || !v.key) throw Error("无法获取模型配置密钥");
  const raw = bytes(v.key);
  if (raw.length !== 32) throw Error("模型配置密钥无效");
  try {
    return await crypto.subtle.importKey("raw", raw, "AES-GCM", false, [
      "encrypt",
      "decrypt",
    ]);
  } finally {
    raw.fill(0);
  }
}
const aad = (scene: string, rev: number) =>
  new TextEncoder().encode("bearlist:ai:v1:" + scene + ":" + rev);
export async function loadProfile(
  scene: string,
  id = epoch,
): Promise<{ profile: Profile; revision: number }> {
  const value = await exchange(id, scene, "read");
  const { revision } = value;
  if (!revision && scene !== "plan")
    return { profile: (await loadProfile("plan", id)).profile, revision };
  if (!value.ciphertext)
    return { profile: { base: "", chat: "", audio: "", key: "" }, revision };
  try {
    const data = bytes(value.ciphertext);
    const plain = await crypto.subtle.decrypt(
      {
        name: "AES-GCM",
        iv: data.slice(0, 12),
        additionalData: aad(scene, revision),
      },
      await importKey(value),
      data.slice(12),
    );
    const { URL, Chat, Audio, Key } = JSON.parse(
      new TextDecoder().decode(plain),
    );
    if (
      ![URL, Chat, Audio, Key].every((s) => typeof s === "string") ||
      !URL ||
      (!Chat && !Audio)
    )
      throw Error();
    checkAccount(id);
    return {
      profile: { base: URL, chat: Chat, audio: Audio, key: Key },
      revision,
    };
  } catch {
    throw Error("无法解密模型配置，请重新登录后重试");
  }
}
export async function saveProfile(
  scene: string,
  p: Profile,
  expected: string,
  id = epoch,
) {
  if (!/^(0|[1-9]\d*)$/.test(expected)) throw Error("请先重新加载模型配置");
  const revision = Number(expected);
  let ciphertext: string | undefined;
  if (p.base) {
    const envelope = await exchange(id, scene, "prepare", revision);
    if (envelope.revision !== revision)
      throw Error("其他设备已更新模型配置，请重新加载");
    const key = await importKey(envelope);
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const plain = new TextEncoder().encode(
      JSON.stringify({ URL: p.base, Chat: p.chat, Audio: p.audio, Key: p.key }),
    );
    const data = await crypto.subtle.encrypt(
      { name: "AES-GCM", iv, additionalData: aad(scene, revision + 1) },
      key,
      plain,
    );
    if (data.byteLength + 12 > 16384) throw Error("模型配置过长");
    ciphertext = btoa(String.fromCharCode(...iv, ...new Uint8Array(data)));
  }
  const reply = await exchange(
    id,
    scene,
    p.base ? "write" : "clear",
    revision,
    ciphertext,
  );
  if (reply.revision !== revision + 1)
    throw Error("无法确认模型配置是否已保存，请重新加载");
}
