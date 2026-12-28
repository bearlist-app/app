import { clearAssistant } from "./aiConfig";
import { merge, type Item } from "../client/model";

export const mobile = location.pathname === "/app" && !(window as any).go;
if (mobile) {
  document.documentElement.classList.add("phone");
  // Safari and some WebViews shrink only the visual viewport for the keyboard.
  // Drop the override on blur, zoom or restoration to avoid a stale short layout.
  const viewport = window.visualViewport;
  if (viewport) {
    const root = document.documentElement;
    const fitKeyboard = () => {
      const editing = document.activeElement?.matches("input, textarea, [contenteditable=true]");
      if (editing && Math.abs(viewport.scale - 1) < 0.01 &&
          viewport.height > 0 && viewport.height < innerHeight - 1) {
        root.style.setProperty("--phone-height", Math.floor(viewport.height) + "px");
      } else {
        root.style.removeProperty("--phone-height");
      }
    };
    viewport.addEventListener("resize", fitKeyboard);
    window.addEventListener("resize", fitKeyboard);
    window.addEventListener("pageshow", fitKeyboard);
    document.addEventListener("focusin", fitKeyboard);
    document.addEventListener("focusout", () => requestAnimationFrame(fitKeyboard));
  }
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
function database() {
  return (opened ??= new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open("bear-mobile", 1);
    req.onupgradeneeded = () => req.result.createObjectStore("lists");
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  }));
}
async function local(raw?: string): Promise<string> {
  if (!account) throw Error("请先登录");
  const db = await database();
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
// Older WebViews support abortable fetch but not AbortSignal.timeout.
function timeoutSignal(ms: number) {
  if (typeof AbortSignal.timeout === "function") return AbortSignal.timeout(ms);
  const controller = new AbortController();
  window.setTimeout(() => controller.abort(), ms);
  return controller.signal;
}
async function request(auth: string, body?: string, etag = "") {
  const response = await fetch(endpoint, {
    method: body ? "PUT" : "GET",
    body,
    credentials: "omit",
    cache: "no-store",
    redirect: "error",
    signal: timeoutSignal(30000),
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
type Device = {
  user: string;
  key: CryptoKey;
  iv: Uint8Array<ArrayBuffer>;
  cipher: ArrayBuffer;
};

// Device credentials are separate from lists and never enter sync payloads.
async function device(value?: Device | null): Promise<Device | undefined> {
  const db = await database();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(
      "lists",
      value === undefined ? "readonly" : "readwrite",
    );
    const store = tx.objectStore("lists");
    const name = "device-session";
    const read = value === undefined ? store.get(name) : undefined;
    if (value === null) store.delete(name);
    else if (value) store.put(value, name);
    tx.oncomplete = () => resolve(read?.result);
    tx.onabort = () => reject(tx.error);
  });
}
function binding(user: string, iv: Uint8Array<ArrayBuffer>) {
  return {
    name: "AES-GCM",
    iv,
    additionalData: new TextEncoder().encode(location.origin + "|" + user),
  };
}
async function saveDevice(user: string, token: string) {
  if (!/^remember-[a-f0-9]{64}$/.test(token)) throw Error("登录凭据无效");
  try {
    const key = await crypto.subtle.generateKey(
      { name: "AES-GCM", length: 256 },
      false,
      ["encrypt", "decrypt"],
    );
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const cipher = await crypto.subtle.encrypt(
      binding(user, iv),
      key,
      new TextEncoder().encode(token),
    );
    await device({ user, key, iv, cipher });
  } catch {
    throw Error("此设备无法安全保存登录状态，请取消勾选记住我");
  }
}
async function verifyAccount(user: string, auth: string) {
  const res = await fetch("/account", {
    credentials: "omit",
    headers: { Authorization: auth },
    redirect: "error",
    cache: "no-store",
    signal: timeoutSignal(15000),
  });
  if (res.status === 401) return false;
  if (!res.ok) throw Error("无法连接小熊日程服务器");
  const data = await res.json();
  if (data.service !== "bearlist" || data.user !== user)
    throw Error("服务器验证失败");
  return true;
}
export const phoneStore = {
  async ResumeLogin() {
    if (!navigator.onLine) return false;
    const saved = await device();
    if (!saved) return false;
    const { user, key, iv, cipher } = saved;
    const pass = new TextDecoder().decode(
      await crypto.subtle.decrypt(binding(user, iv), key, cipher),
    );
    const auth = headers(user, pass);
    if (!(await verifyAccount(user, auth))) {
      await device(null);
      localStorage.removeItem("bear-offline");
      return false;
    }
    clearAssistant();
    account = "account:" + user;
    authorization = auth;
    return true;
  },
  async TeamSync(body: string) {
    if (!authorization) throw Error("请先登录");
    const response = await fetch("/team.json", {
      method: "POST",
      redirect: "error",
      credentials: "omit",
      cache: "no-store",
      signal: timeoutSignal(30000),
      headers: {
        "Content-Type": "application/json",
        Authorization: authorization,
      },
      body,
    });
    const raw = await response.text();
    if (!response.ok)
      throw Error(
        response.status === 401
          ? "请重新登录"
          : raw.slice(0, 140) || "协作请求失败",
      );
    const data = JSON.parse(raw);
    if (
      data.version !== 1 ||
      data.user !== account.slice(8) ||
      !Array.isArray(data.rooms) ||
      !Array.isArray(data.items)
    )
      throw Error("协作响应格式错误或账号不匹配");
    return raw;
  },
  async AccountRequest(_server: string, op: string, body: string) {
    const r = await fetch("/" + op, {
      method: "POST",
      credentials: "omit",
      redirect: "error",
      cache: "no-store",
      signal: timeoutSignal(op === "sync/changes" ? 60000 : 15000),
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
  async Login(
    _url: string,
    user: string,
    pass: string,
    original?: string,
    remember = false,
  ) {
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
      if (!(await verifyAccount(user, auth)))
        throw Error("账号或密码错误，请重新输入");
      if (remember) await saveDevice(user, pass);
      else await device(null);
      localStorage.setItem(
        "bear-offline",
        JSON.stringify({ user, verifier, expiry: Date.now() + 7 * 86400000 }),
      );
    }
    clearAssistant();
    account = "account:" + user;
    authorization = auth;
  },
  async Logout() {
    clearAssistant();
    await device(null);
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
