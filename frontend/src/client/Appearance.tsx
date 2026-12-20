import { useState } from "react";
import { Check } from "lucide-react";
const themes = [
  ["sky", "晴空蓝", "清爽三栏", "#f4f7ff", "#4b69eb"],
  ["forest", "松林", "深绿侧栏", "#173f38", "#66ddaf"],
  ["plum", "紫藤", "柔和圆角", "#f3edff", "#8553cc"],
  ["sand", "手账", "暖纸与衬线", "#f6eada", "#a85125"],
  ["graphite", "石墨", "紧凑高对比", "#f1f2f4", "#232936"],
  ["night", "星夜", "深色护眼", "#1f293e", "#94b6ff"],
];
function apply(code: string) {
  document.documentElement.dataset.theme = code;
  localStorage.setItem("bear-theme", code);
}
apply(
  themes.find((t) => t[0] === localStorage.getItem("bear-theme"))?.[0] || "sky",
);
export function Appearance() {
  const [selected, set] = useState(document.documentElement.dataset.theme);
  return (
    <>
      <h2>外观主题</h2>
      <div className="themeGrid">
        {themes.map(([k, name, caption, bg, accent]) => (
          <button
            key={k}
            aria-label={name}
            aria-pressed={k === selected}
            onClick={() => {
              apply(k);
              set(k);
            }}
          >
            <div className="sample" style={{ background: bg, color: accent }}>
              <i />
              <span style={{ background: k === "night" ? "#303e58" : "white" }}>
                <i />
                <i />
                <i />
              </span>
            </div>
            <div className="proline">
              <b>{name}</b>
              <div className="grow" />
              {selected === k && <Check className="blue" size={16} />}
            </div>
            <small>{caption}</small>
          </button>
        ))}
      </div>
      <p>单击立即切换，选择保存在这台电脑上。</p>
    </>
  );
}
