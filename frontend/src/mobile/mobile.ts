import { merge, type Item } from "../client/model";

export const mobile = location.pathname === "/app" && !(window as any).go;
if (mobile) {
  document.documentElement.classList.add("phone");
  if (
    "serviceWorker" in navigator &&
    !navigator.userAgent.includes("BearListAndroid/")
  )
    void installOfflineApp();
}

async function installOfflineApp() {
  try {
    const registration = await navigator.serviceWorker.register("/sw.js", {
      updateViaCache: "none",
    });
    let lastCheck = Date.now();
    const update = () => {
      if (!navigator.onLine || document.hidden || registration.installing)
        return;
      lastCheck = Date.now();
      void registration.update().catch(() => {});
    };
    window.addEventListener("online", update);
    document.addEventListener("visibilitychange", () => {
      if (Date.now() - lastCheck > 60_000) update();
    });
    window.setInterval(update, 5 * 60_000);
  } catch {
    document.documentElement.dataset.offline = "unavailable";
  }
}

// Commit on transaction completion so a storage quota error is visible.
let opened: Promise<IDBDatabase> | undefined;
async function local(raw?: string): Promise<string> {
  if (!account) throw Error("请先登录");
  const db = await (opened ??= new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open("bear-mobile", 1);
    req.onupgradeneeded = () => req.result.createObjectStore("lists");
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  }));
  return new Promise((resolve, reject) => {
    const tx = db.transaction(
      "lists",
      raw === undefined ? "readonly" : "readwrite",
    );
    const store = tx.objectStore("lists");
    const result =
      raw === undefined ? store.get(account) : store.put(raw, account);
    tx.oncomplete = () => resolve(result.result || "");
    tx.onabort = () => reject(tx.error);
  });
}

let authorization = "",
  account = "";
async function offlineVerifier(user: string, pass: string) {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(pass),
    "PBKDF2",
    false,
    ["deriveBits"],
  );
  const bytes = await crypto.subtle.deriveBits(
    {
      name: "PBKDF2",
      salt: encoder.encode(location.origin + "|bear|" + user),
      iterations: 600000,
      hash: "SHA-256",
    },
    key,
    256,
  );
  return btoa(String.fromCharCode(...new Uint8Array(bytes)));
}
export const endpoint = location.origin + "/bearlist.json";
function headers(user: string, pass: string) {
  if (!window.isSecureContext) throw Error("请通过 HTTPS 连接服务器");
  if (!user || !pass || user.includes(":")) throw Error("请填写有效账号和密码");
  return (
    "Basic " +
    btoa(String.fromCharCode(...new TextEncoder().encode(user + ":" + pass)))
  );
}
async function request(auth: string, body?: string, etag = "") {
  const response = await fetch(endpoint, {
    method: body ? "PUT" : "GET",
    body,
    credentials: "omit",
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(30000),
    headers: {
      Authorization: auth,
      ...(body
        ? {
            "Content-Type": "application/json",
            [etag ? "If-Match" : "If-None-Match"]: etag || "*",
          }
        : {}),
    },
  });
  if (response.status === 401) throw Error("账号或密码错误，请重新登录");
  return response;
}
export const phoneStore = {
  async AccountRequest(_server: string, op: string, body: string) {
    const r = await fetch("/" + op, {
      method: "POST",
      credentials: "omit",
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(op === "sync/changes" ? 60000 : 15000),
      headers: {
        "Content-Type": "application/json",
        "X-Bear-App": "1",
        ...(op.startsWith("member/") || op === "sync/changes"
          ? { Authorization: authorization }
          : {}),
      },
      body,
    });
    if (op === "sync/changes") {
      if (r.status === 404 || r.status === 405) return '{"legacy":true}';
      if (!r.ok) throw Error("同步失败 HTTP " + r.status);
    }
    return r.text();
  },
  Load: () => local(),
  Save: async (raw: string) => {
    await local(raw);
  },
  async Login(_url: string, user: string, pass: string, original?: string) {
    const auth = headers(user, pass);
    const verifier = await offlineVerifier(user, original || pass);
    if (!navigator.onLine) {
      const previous = JSON.parse(
        localStorage.getItem("bear-offline") || "null",
      );
      if (
        !previous ||
        previous.user !== user ||
        previous.expiry < Date.now() ||
        previous.verifier !== verifier
      )
        throw Error("请联网登录，或使用最近登录的账号和密码");
    } else {
      const res = await fetch("/account", {
        credentials: "omit",
        headers: { Authorization: auth },
        redirect: "error",
        cache: "no-store",
        signal: AbortSignal.timeout(15000),
      });
      if (res.status === 401) throw Error("账号或密码错误，请重新输入");
      if (!res.ok) throw Error("无法连接小熊清单服务器");
      const data = await res.json();
      if (data.service !== "bearlist" || data.user !== user)
        throw Error("服务器验证失败");
      localStorage.setItem(
        "bear-offline",
        JSON.stringify({ user, verifier, expiry: Date.now() + 7 * 86400000 }),
      );
    }
    account = "account:" + user;
    authorization = auth;
  },
  async Logout() {
    authorization = "";
    account = "";
    localStorage.removeItem("bear-offline");
  },
  async Cloud() {
    return [endpoint, account.slice(8)];
  },
  async Sync(raw: string) {
    if (!authorization) throw Error("请先登录");
    const localItems: Item[] = JSON.parse(raw).items;
    for (let i = 0; i < 4; i++) {
      const res = await request(authorization);
      if (res.status !== 404 && res.status !== 200)
        throw Error("读取失败 " + res.status);
      const tag = res.status === 200 ? res.headers.get("ETag") || "" : "";
      if (res.status === 200 && !/^"[^"]+"$/.test(tag))
        throw Error("同步服务未返回有效的版本号");
      const remote =
        res.status === 200 ? await res.json() : { version: 1, items: [] };
      if (remote.version !== 1 || !Array.isArray(remote.items))
        throw Error("无法读取云端数据");
      const items = merge(remote.items, localItems);
      const data = JSON.stringify({ version: 1, items });
      if (tag && JSON.stringify(remote) === data) return data;
      const put = await request(authorization, data, tag);
      if (put.status === 412) continue;
      if (!put.ok) throw Error("保存失败 " + put.status);
      return data;
    }
    throw Error("其他设备正在修改，请稍后同步");
  },
};
