// Keep this separate from the module bundle so even a parse error is recoverable.
(function () {
  if (
    location.pathname !== "/app" ||
    !/BearListAndroid\//.test(navigator.userAgent)
  )
    return;
  var root = document.getElementById("root");
  if (!root) return;
  window.setTimeout(function () {
    if (root.hasChildNodes()) return;
    var panel = document.createElement("div");
    panel.setAttribute("role", "alert");
    panel.style.cssText =
      "padding:20vh 24px 0;text-align:center;line-height:1.7;color:#24304a;background:white;height:100vh;box-sizing:border-box";
    var text = document.createElement("p");
    text.style.marginBottom = "20px";
    text.textContent =
      "小熊日程未能启动。请重新打开，若仍失败，请更新 Android 系统 WebView 或 Chrome 后重试。";
    var retry = document.createElement("button");
    retry.type = "button";
    retry.textContent = "重新打开";
    retry.style.cssText =
      "background:#4262db;color:white;border:0;border-radius:12px;font-size:16px;padding:12px 24px";
    retry.onclick = function () {
      location.reload();
    };
    panel.appendChild(text);
    panel.appendChild(retry);
    root.appendChild(panel);
  }, 5000);
})();
