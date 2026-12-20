import test from "node:test";
import assert from "node:assert/strict";
import { SyncCursor } from "../frontend/src/client/delta.ts";
const tag = (i) => String(i).repeat(64);
const row = (id, n) => ({ id, updated: n, rev: "r" + n, kind: "task" });
test("空闲轮询不上传清单，冲突后只重试未合并的变更", async () => {
  const cursor = new SyncCursor();
  const rows = [row("a", 1), row("b", 1)];
  const boot = await cursor.exchange("a", [], async (req) => {
    assert.deepEqual(req, { base: "", items: [] });
    return { tag: tag(1), full: true, accepted: false, items: rows };
  });
  assert.deepEqual(boot, rows);
  assert.equal(
    await cursor.exchange("a", boot, async (req) => {
      assert.deepEqual(req, { base: tag(1), items: [] });
      return { tag: tag(1), accepted: true };
    }),
    boot,
  );
  const pending = row("a", 2);
  const tombstone = { ...row("b", 2), deleted: true };
  const result = await cursor.exchange("a", [pending, rows[1]], async (req) => {
    assert.deepEqual(req.items, [pending]);
    if (req.base === tag(1))
      return { tag: tag(2), accepted: false, items: [tombstone] };
    assert.equal(req.base, tag(2));
    return { tag: tag(3), accepted: true };
  });
  assert.deepEqual(result, [pending, tombstone]);
  await cursor.exchange("b", [], async (req) => {
    assert.deepEqual(req, { base: "", items: [] });
    return { tag: tag(4), accepted: false, full: true, items: [] };
  });
});
test("网络异常不推进同步版本，旧服务可回退", async () => {
  const cursor = new SyncCursor();
  const local = [row("a", 2)];
  await assert.rejects(
    cursor.exchange("x", local, async (req) => {
      if (!req.base)
        return { tag: tag(1), accepted: false, full: true, items: [] };
      throw Error("timeout");
    }),
  );
  assert.equal(
    await cursor.exchange("x", local, async (req) => {
      assert.equal(req.base, "");
      return { legacy: true };
    }),
    undefined,
  );
});
