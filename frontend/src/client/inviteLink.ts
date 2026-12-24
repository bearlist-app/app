export type Invitation = {
  id: string;
  owner: string;
  title: string;
  code: string;
  approval: boolean;
  expires: number;
  status: "owner" | "ready" | "joined" | "pending" | "rejected";
  applicants?: string[];
};
export type InviteRequest = {
  action:
    | "preview"
    | "join"
    | "withdraw"
    | "invite"
    | "revoke"
    | "approve"
    | "reject";
  id?: string;
  member?: string;
  code?: string;
  days?: number;
  approval?: boolean;
};
const codePattern = /^[A-HJ-NP-Z2-9]{8}$/;
export function inviteCode(input: string, origin: string) {
  const raw = input.trim();
  const code = raw.toUpperCase().replace(/[\s-]/g, "");
  if (codePattern.test(code)) return code;
  try {
    // Accept the exact line copied from a share message, including its caption.
    const links = raw.split(/\s+/).filter((line) => /^https?:\/\//i.test(line));
    if (links.length !== 1) return "";
    const url = new URL(links[0]);
    if (
      url.origin !== origin ||
      url.username ||
      url.password ||
      url.search ||
      url.pathname !== "/join"
    )
      return "";
    const token = url.hash.slice(1);
    return codePattern.test(token) ? token : "";
  } catch {
    return "";
  }
}
const key = "bear-team-invitation";
export function rememberInvite(code: string) {
  sessionStorage.setItem(key, code);
}
export function captureInvite() {
  const code = location.hash.match(/^#invite=([A-HJ-NP-Z2-9]{8})$/)?.[1];
  if (code && location.pathname === "/app") {
    rememberInvite(code);
    history.replaceState(null, "", "/app");
    return code;
  }
  return "";
}
export function consumeInvite() {
  const saved = sessionStorage.getItem(key) || "";
  sessionStorage.removeItem(key);
  return codePattern.test(saved) ? saved : "";
}
