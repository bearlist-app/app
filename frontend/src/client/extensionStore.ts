import { mobile } from "../mobile/mobile";
import { get as current, set, requestAccount } from "./store";
const featureDefaults: Record<string, boolean> = {
  stats: true,
  timeline: true,
  team: true,
  assistant: true,
  integrations: true,
};
export function extensionState() {
  return {
    member: {
      vip: false,
      allowed: {} as Record<string, boolean>,
      revision: 0,
      names: {} as Record<string, string>,
      vipOnly: { ...featureDefaults },
      until: 0,
      channels: [] as string[],
      prices: {} as Record<string, number>,
      orders: [] as {
        ID: string;
        Paid: number;
        Channel: string;
        Cents: number;
        Days: number;
      }[],
    },
    memberError: "",
  };
}
let expiryTimer = 0,
  sequence = 0;
export const refreshMember = () => refresh(false);
async function refresh(light: boolean) {
  const id = ++sequence;
  try {
    const previous = current().member;
    let member =
      light && !current().memberError
        ? await requestAccount("", "member/access")
        : null;
    if (id !== sequence) return;
    if (
      !member ||
      member.revision !== previous.revision ||
      member.until !== previous.until ||
      member.vip !== previous.vip
    ) {
      member = await requestAccount("", "member/status", { mobile });
      if (!Array.isArray(member.orders)) throw Error("会员状态无效");
    }
    if (id !== sequence) return;
    if (typeof member.vip !== "boolean") throw Error("服务端暂不支持会员");
    const allowed = Object.fromEntries(
      Object.keys(featureDefaults).map((key) => [
        key,
        member.allowed?.[key] === true,
      ]),
    );
    set({
      member: {
        ...current().member,
        ...member,
        vipOnly: { ...featureDefaults, ...member.vipOnly },
        allowed,
      },
      memberError: member.allowed ? "" : "请升级服务端以验证高级功能",
    });
    clearTimeout(expiryTimer);
    if (member.vip && member.until && member.now)
      expiryTimer = window.setTimeout(
        () => {
          set({ member: { ...current().member, vip: false, allowed: {} } });
          void refreshMember();
        },
        Math.max(0, Math.min(2147483647, member.until - member.now)),
      );
  } catch {
    if (id === sequence)
      set({
        memberError: "会员状态暂不可用，请联网刷新",
        member: { ...current().member, vip: false, allowed: {}, channels: [] },
      });
  }
}
export function startExtensions() {
  void refreshMember();
  const poll = async () => {
    if (navigator.onLine && !document.hidden) await refresh(true);
    window.setTimeout(poll, 55000 + Math.random() * 10000);
  };
  window.setTimeout(poll, 55000 + Math.random() * 10000);
  window.addEventListener("focus", refreshMember);
  window.addEventListener("offline", () => {
    ++sequence;
    clearTimeout(expiryTimer);
    set({
      member: { ...current().member, vip: false, allowed: {}, channels: [] },
      memberError: "请联网验证高级功能",
    });
  });
  window.addEventListener("online", refreshMember);
}
