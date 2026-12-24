import test from "node:test";
import assert from "node:assert/strict";
import { inviteCode } from "../frontend/src/client/inviteLink.ts";
const base = "https://cloud.example.test";
const code = "B7ZR9K2D",
  link = base + "/join#" + code;
test("支持完整分享文案、分组邀请码与原始链接", () => {
  for (const raw of [
    "b7zr-9k2d",
    "B7ZR 9K2D",
    link,
    "邀请你加入小熊日程「露营」\n" + link + "\n邀请码 " + code + " · 需审批",
  ]) {
    assert.equal(inviteCode(raw, base), code);
  }
});
test("只识别同服务的单一邀请，不混用扫码登录或外部链接", () => {
  for (const raw of [
    base + "/app#pair=12345678",
    link.replace("https", "http"),
    link.replace("cloud.", "x@cloud."),
    link + "\n" + link,
    link + "?a=b",
    base + "/join?test#" + code,
    "OOOO0000",
    "https://example.org/join#" + code + "\n邀请码 " + code,
  ]) {
    assert.equal(inviteCode(raw, base), "");
  }
});
