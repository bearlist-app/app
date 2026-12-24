// Only injected into the isolated, hidden Windows test executable.
window.addEventListener("load", async () => {
  const delay = (ms) => new Promise((r) => setTimeout(r, ms));
  async function wait(selector) {
    for (let i = 0; i < 160; i++) {
      const el = document.querySelector(selector);
      if (el && !el.disabled) return el;
      await delay(80);
    }
    throw Error(selector);
  }
  async function fill(selector, value) {
    const el = await wait(selector);
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    ).set.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
    await delay(120);
    return el;
  }
  try {
    await fill("[name=username]", "desktop");
    await fill("[name=password]", "isolated-invite-test");
    (await wait(".enter")).click();
    (await wait(".invJoin")).click();
    await fill('[aria-label="邀请码或邀请链接"]', "__INVITE_CODE__");
    (await wait(".invitePanel form .primary")).click();
    (await wait(".invitePanel > .primary")).click();
    await wait(".head .invHead, .task .copy");
    while (
      document.querySelector(".invitePanel") ||
      document.querySelector("h1")?.textContent !== "露营"
    )
      await delay(120);
    (await fill("#quick", "来自 Windows 的协作任务")).form.requestSubmit();
  } catch (e) {
    window.runtime.WindowSetTitle("QA invite failure " + e.message);
  }
});
