// Inserted only into the isolated Windows QA binary by tests/build-qa.ps1.
window.addEventListener("load", async () => {
  const $ = (s) => document.querySelector(s);
  const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const wait = async (stage, fn, ms = 20000) => {
    const deadline = Date.now() + ms;
    do {
      const value = fn();
      if (value) return value;
      await pause(100);
    } while (Date.now() < deadline);
    throw Error(stage);
  };
  const fill = (el, text) => {
    Object.getOwnPropertyDescriptor(
      Object.getPrototypeOf(el),
      "value",
    ).set.call(el, text);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  };
  const submit = async (title) => {
    fill(await wait("quick", () => $("#quick")), title);
    await pause(80);
    $("#quick").form.requestSubmit();
    await wait(
      "editor",
      () => $('.editor [aria-label="任务标题"]')?.value === title,
    );
    $('[title="关闭详情"]').click();
    await pause(80);
  };
  const row = (title) =>
    Array.from(document.querySelectorAll(".task")).find((r) =>
      r.querySelector(".copy")?.textContent.includes(title),
    );
  try {
    await wait("login", () => $(".loginPage"));
    fill($("[name=username]"), "journey");
    fill($("[name=password]"), "journey-test-local-123");
    await pause(80);
    $(".enter").click();
    await wait("first sync", () =>
      $(".bottom")?.textContent.includes("已同步"),
    );
    await submit("电脑端发起复核");
    let previous = 0;
    await wait(
      "two mobile edits",
      () => {
        if (
          row("离线整理图纸") &&
          row("现场复核进度") &&
          row("电脑端发起复核")?.querySelector('.rowPriority[data-level="3"]')
        )
          return true;
        const now = Date.now();
        if (now - previous > 2500) {
          $('.bottom [title="立即同步"]')?.click();
          previous = now;
        }
      },
      210000,
    );
    row("离线整理图纸").click();
    const note = await wait(
      "offline note",
      () =>
        $('.editor [aria-label="备注"]')?.value === "离线已保存" &&
        $('.editor [aria-label="备注"]'),
    );
    fill(note, "电脑已核对");
    await pause(150);
    $('[title="关闭详情"]').click();
    await pause(150);
    row("现场复核进度").querySelector(".tick").click();
    await wait(
      "final upload",
      () =>
        $(".bottom")?.textContent.includes("已同步") &&
        row("现场复核进度")?.querySelector(".tick.checked"),
    );
    window.runtime.WindowSetTitle("QA sync complete");
  } catch (e) {
    window.runtime.WindowSetTitle("QA sync failure " + e.message);
  }
});
