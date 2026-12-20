// Some WebKit builds advertise variable fonts and even measure their text
// differently, but paint every Chinese character at the lightest weight.
export async function checkFontWeights() {
  const family = '"Noto Sans SC Variable"';
  const sample = "清";
  const weights = [400, 700].map((w) => w + " 40px " + family);
  const loaded = await Promise.all(
    weights.map((font) => document.fonts.load(font, sample)),
  );
  if (loaded.some((faces) => !faces.length)) return;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 52;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return;
  const [regular, bold] = weights.map((font) => {
    ctx.clearRect(0, 0, 52, 52);
    ctx.font = font;
    ctx.fillText(sample, 4, 40);
    const pixels = ctx.getImageData(0, 0, 52, 52).data;
    let total = 0;
    for (let i = 3; i < pixels.length; i += 4) total += pixels[i];
    return total;
  });
  if (regular > 0 && bold <= regular * 1.05)
    document.documentElement.classList.add("systemCJK");
}
