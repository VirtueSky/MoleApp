import { describe, expect, it } from "vitest";
import { defaultSelection, formatBytes, groupItems, sizeText, summarize } from "./format";
import type { ScanItem } from "./types";

const item = (id: number, over: Partial<ScanItem> = {}): ScanItem => ({
  id, path: `/Users/me/${id}`, displayPath: `~/${id}`, category: "c", label: "x", bytes: 1000, risk: "low",
  deletable: true, selected: true, deletionMode: "trash", ...over,
});

describe("formatBytes", () => {
  it("uses decimal units and never hides an unknown size as zero", () => {
    expect(formatBytes(0)).toBe("0 B");
    expect(formatBytes(1500)).toBe("1.5 KB");
    expect(formatBytes(494_000_000_000)).toBe("494 GB");
    expect(formatBytes(null)).toBe("Chưa rõ");
    expect(sizeText({ bytes: 0, hasUnknownSize: true })).toBe("chưa rõ dung lượng");
    expect(sizeText({ bytes: 1500, hasUnknownSize: true })).toBe("ít nhất 1.5 KB");
  });
});

describe("selection", () => {
  it("preselects only low-risk items that the engine picked and can delete", () => {
    const items = [item(0), item(1, { risk: "medium" }), item(2, { deletable: false }), item(3, { selected: false }), item(4)];
    expect([...defaultSelection(items)]).toEqual([0, 4]);
  });
  it("reports unknown sizes and permanent deletions", () => {
    const items = [item(0), item(1, { bytes: null, deletionMode: "permanent" }), item(2)];
    expect(summarize(items, new Set([0, 1]))).toEqual({ count: 2, bytes: 1000, hasUnknownSize: true, permanent: 1 });
  });
});

describe("groupItems", () => {
  it("groups by label, largest first, and keeps locked rows and the Trash apart", () => {
    const result = groupItems([
      item(0, { label: "small" }), item(1, { label: "big", bytes: 9000 }), item(2, { label: "small" }),
      item(3, { label: "small", deletable: false }), item(4, { displayPath: "~/.Trash/a" }), item(5, { category: "d" }),
    ]);
    expect(result.map(c => c.category)).toEqual(["c", "d"]);
    expect(result[0]!.groups.map(g => [g.label, g.items.length])).toEqual([["big", 1], ["small", 2], ["small", 1], ["Thùng rác", 1]]);
  });
});
