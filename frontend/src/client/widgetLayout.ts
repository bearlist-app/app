// Wails 2 uses logical sizes everywhere, but Win32 SetPos takes physical
// pixels relative to the monitor work area. GetPosition is screen-relative.
const width = 280,
  height = 530,
  minHeight = 300;
export function widgetLayout(
  slot: number,
  area: { width: number; height: number },
  saved?: { x: number; y: number; w: number; h: number },
) {
  const right = Math.max(0, area.width - width - 20),
    bottom = Math.max(0, area.height - height - 24);
  const x =
    slot === 4
      ? Math.min(right, Math.round((right + 20) / 2))
      : slot % 2 === 0
        ? right
        : Math.min(20, right);
  const y = slot === 2 || slot === 3 ? bottom : Math.min(24, bottom);
  if (saved) {
    const { w, h, x: left, y: top } = saved;
    if (
      [left, top, w, h].every(Number.isFinite) &&
      w >= width &&
      h >= minHeight &&
      left >= 0 &&
      top >= 0 &&
      left + w <= area.width + 1 &&
      top + h <= area.height + 1
    )
      return saved;
  }
  return {
    x,
    y,
    w: width,
    h: Math.max(minHeight, Math.min(height, area.height - 48)),
  };
}
export function positionWidget(
  kind: string,
  slot: number,
  layout: number,
  locked: () => boolean,
) {
  const rt = (window as any).runtime;
  const win = navigator.platform.startsWith("Win");
  const linux = navigator.platform.includes("Linux");
  const scale = () => (win ? window.devicePixelRatio || 1 : 1);
  const origin = () => ({
    x: (screen as any).availLeft || 0,
    y: (screen as any).availTop || 0,
  });
  const key = "bear-widget-position-" + kind;
  let saved;
  try {
    const v = JSON.parse(localStorage.getItem(key) || "{}");
    if ((v.layout ?? 0) === layout) {
      // Older builds stored unscaled Windows coordinates. Migrate the old
      // untouched 390 x 530 default, keeping explicitly resized windows.
      if (v.version === 2) saved = v;
      else if (v.w !== 390 || v.h !== 530)
        saved = {
          ...v,
          x: Math.round(v.x / scale()),
          y: Math.round(v.y / scale()),
        };
    }
  } catch {}
  const area = { width: screen.availWidth, height: screen.availHeight };
  const standard = widgetLayout(slot, area);
  const box = widgetLayout(slot, area, saved);
  const offset = origin();
  rt.WindowSetMinSize(width, minHeight);
  rt.WindowSetMaxSize(4096, 4096);
  rt.WindowSetSize(box.w, box.h);
  rt.WindowSetPosition(
    Math.round((box.x + (linux ? offset.x : 0)) * scale()),
    Math.round((box.y + (linux ? offset.y : 0)) * scale()),
  );
  let reading = false,
    disposed = false;
  const remember = async () => {
    if (reading || disposed || document.hidden) return;
    reading = true;
    try {
      const pos = await rt.WindowGetPosition();
      if (disposed) return;
      const offset = origin();
      const x = Math.round(pos.x / scale() - (win || linux ? offset.x : 0));
      const y = Math.round(pos.y / scale() - (win || linux ? offset.y : 0));
      if (x >= 0 && y >= 0 && innerWidth >= width && innerHeight >= minHeight) {
        // Only persist custom geometry. A default window should follow its
        // new slot when other widgets have been closed or reordered.
        if (
          Math.abs(x - standard.x) <= 1 &&
          Math.abs(y - standard.y) <= 1 &&
          Math.abs(innerWidth - standard.w) <= 1 &&
          Math.abs(innerHeight - standard.h) <= 1
        ) {
          if (localStorage.getItem(key)) localStorage.removeItem(key);
          return;
        }
        const prefs = JSON.stringify({
          version: 2,
          layout,
          x,
          y,
          w: innerWidth,
          h: innerHeight,
        });
        if (localStorage.getItem(key) !== prefs)
          localStorage.setItem(key, prefs);
      }
    } finally {
      reading = false;
    }
  };
  const timer = window.setInterval(remember, 1500);
  const lock = window.setTimeout(() => {
    if (locked()) {
      rt.WindowSetMinSize(box.w, box.h);
      rt.WindowSetMaxSize(box.w, box.h);
    }
  }, 100);
  return () => {
    disposed = true;
    clearTimeout(lock);
    clearInterval(timer);
  };
}
