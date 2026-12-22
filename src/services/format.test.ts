import { describe, expect, it } from "vitest";
import { defaultSelection, formatBytes, summarize } from "./format";
import type { ScanItem } from "./types";

const item = (id: string, over: Partial<ScanItem> = {}): ScanItem => ({
  id, category: "c", label: id, displayPath: "~/x", bytes: 1000, risk: "low",
  requiresElevation: false, deletionMode: "trash", ...over,
});

describe("formatBytes", () => {
  it("uses decimal units and never hides an unknown size as zero", () => {
    expect(formatBytes(0)).toBe("0 B");
    expect(formatBytes(1500)).toBe("1.5 KB");
    expect(formatBytes(494_000_000_000)).toBe("494 GB");
    expect(formatBytes(null)).toBe("Chưa rõ");
  });
});

describe("selection", () => {
  const items = [item("a"), item("b", { risk: "medium" }), item("c", { requiresElevation: true }),
    item("d", { bytes: null, deletionMode: "permanent" })];
  it("preselects only low-risk items without elevation", () => {
    expect([...defaultSelection(items)]).toEqual(["a", "d"]);
  });
  it("reports unknown sizes and permanent deletions", () => {
    expect(summarize(items, new Set(["a", "d"]))).toEqual({ count: 2, bytes: 1000, hasUnknownSize: true, permanent: 1 });
  });
});
