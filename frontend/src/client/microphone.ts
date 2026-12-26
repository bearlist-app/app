// Only APKs with the corresponding WebView handler advertise this capability.
// The permission result never contains audio. WebView still checks the origin
// and Android permission independently when getUserMedia opens the device.
function androidPermission() {
  return new Promise<void>((resolve, reject) => {
    const id = Array.from(crypto.getRandomValues(new Uint8Array(16)), (n) =>
      n.toString(16).padStart(2, "0"),
    ).join("");
    const prefix = "bearlist-mic:" + id + ":";
    const timeout = window.setTimeout(() => finish("timeout"), 60000);
    function receive(event: MessageEvent) {
      if (typeof event.data === "string" && event.data.startsWith(prefix))
        finish(event.data.slice(prefix.length));
    }
    function finish(status: string) {
      window.clearTimeout(timeout);
      window.removeEventListener("message", receive);
      if (status === "granted") resolve();
      else reject(new DOMException("Microphone", status === "denied"
        ? "NotAllowedError" : status === "busy" ? "NotReadableError" : "AbortError"));
    }
    window.addEventListener("message", receive);
    try {
      location.assign("bearlist-mic://request/" + id);
    } catch {
      finish("failed");
    }
  });
}

export async function microphone(current: () => boolean) {
  if (/\bBearListMic\/1\b/.test(navigator.userAgent) &&
      navigator.userAgent.includes("BearListAndroid/"))
    await androidPermission();
  if (!current()) throw new DOMException("Cancelled", "AbortError");
  if (!navigator.mediaDevices?.getUserMedia ||
      (!window.MediaRecorder && !window.AudioContext))
    throw new DOMException("Microphone", "NotSupportedError");
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  if (!current()) {
    stream.getTracks().forEach((t) => t.stop());
    throw new DOMException("Cancelled", "AbortError");
  }
  return stream;
}

export function microphoneError(error: unknown) {
  switch ((error as { name?: string } | null)?.name) {
    case "NotAllowedError":
    case "SecurityError":
      return navigator.userAgent.includes("BearListAndroid/")
        ? "请在系统设置 → 应用 → 小熊日程 → 权限中允许麦克风，然后重试。"
        : "请在系统或浏览器设置中允许麦克风访问。";
    case "NotFoundError":
    case "NotReadableError":
      return "麦克风不可用，请检查系统麦克风开关，关闭占用麦克风的应用后重试。";
    case "NotSupportedError":
      return "当前环境不支持录音，请更新浏览器或系统 WebView，或改用文字输入。";
    case "AbortError":
      return "未完成麦克风授权，请重新点击录音并确认系统提示。";
    default:
      return "无法启动录音，请重试或改用文字输入。";
  }
}
