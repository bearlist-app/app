import type { Item } from "./model";

type Stamp = Pick<Item, "updated" | "rev">;
type Change = { base: string; items: Item[] };
type Answer = {
  tag: string;
  accepted: boolean;
  full?: boolean;
  items?: Item[];
  legacy?: boolean;
};
const newer = (a: Stamp, b?: Stamp) =>
  !b || a.updated > b.updated || (a.updated === b.updated && a.rev > b.rev);

// A checkpoint only records revisions that the server confirmed. Losing
// it triggers a full comparison, never an unconditional replacement.
export class SyncCursor {
  private account = "";
  private tag = "";
  private versions = new Map<string, Stamp>();

  reset() {
    this.versions.clear();
    this.tag = "";
    this.account = "";
  }

  async exchange(
    account: string,
    local: Item[],
    send: (data: Change) => Promise<Answer>,
  ) {
    const records = new Map(local.map((r) => [r.id, r]));
    if (
      this.account !== account ||
      !this.tag ||
      [...this.versions].some(([id, stamp]) => {
        const row = records.get(id);
        return !row || newer(stamp, row);
      })
    )
      this.reset();
    let tag = this.tag;
    const versions = new Map(this.versions);
    let changed = false;
    for (let attempt = 0; attempt < 5; attempt++) {
      const items = tag
        ? [...records.values()].filter((r) => newer(r, versions.get(r.id)))
        : [];
      const request = { base: tag, items };
      if (
        items.length &&
        new TextEncoder().encode(JSON.stringify(request)).length >
          4 * 1024 * 1024
      ) {
        this.reset();
        return undefined;
      }
      const answer = await send(request);
      if (answer.legacy) {
        this.reset();
        return undefined;
      }
      if (
        !/^[a-f0-9]{64}$/.test(answer.tag) ||
        typeof answer.accepted !== "boolean"
      )
        throw Error("无法验证同步版本");
      if (answer.accepted) {
        if (!tag || answer.full || answer.items) throw Error("同步确认无效");
        for (const r of items)
          versions.set(r.id, { updated: r.updated, rev: r.rev });
        this.versions = versions;
        this.tag = answer.tag;
        this.account = account;
        return changed ? [...records.values()] : local;
      }
      if (!Array.isArray(answer.items) || (!tag && !answer.full))
        throw Error("同步响应不完整");
      if (answer.full) versions.clear();
      for (const r of answer.items) {
        if (!r?.id || !r.rev || !Number.isSafeInteger(r.updated))
          throw Error("同步记录无效");
        versions.set(r.id, { updated: r.updated, rev: r.rev });
        if (newer(r, records.get(r.id))) {
          records.set(r.id, r);
          changed = true;
        }
      }
      tag = answer.tag;
      if (![...records.values()].some((r) => newer(r, versions.get(r.id)))) {
        this.versions = versions;
        this.tag = tag;
        this.account = account;
        return changed ? [...records.values()] : local;
      }
    }
    throw Error("其他设备正在更新，请稍后重试");
  }
}
