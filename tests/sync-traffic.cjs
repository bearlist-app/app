// Count both incremental requests and legacy fallback traffic in manual mode.
module.exports = function syncTraffic(page, base) {
  const isDelta = (req) =>
    req.url() === base + "/sync/changes" && req.method() === "POST";
  const counts = { delta: 0, legacy: 0 };
  page.on("request", (req) => {
    if (isDelta(req)) counts.delta++;
    if (req.url() === base + "/bearlist.json") counts.legacy++;
  });
  return {
    counts,
    next: () => page.waitForResponse((res) => isDelta(res.request())),
  };
};
