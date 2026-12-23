import { describe, expect, it } from "vitest";
import { batteryState, batteryTime, defaultSelection, formatBytes, formatMemory, groupItems, mainBattery, mainDisk, networkRates, sizeText, summarize } from "./format";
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

describe("formatMemory", () => {
  it("shows a 24 GB Mac as 24 GB", () => {
    expect(formatMemory(24 * 1024 ** 3)).toBe("24.0 GB");
    expect(formatMemory(345 * 1024 ** 2)).toBe("345 MB");
    expect(formatMemory(null)).toBe("Chưa rõ");
  });
});

describe("battery", () => {
  it("translates known states and keeps unknown ones", () => {
    expect(batteryState("AC attached")).toBe("Đang cắm nguồn, không sạc");
    expect(batteryState("Unknown")).toBe("Chưa rõ");
    expect(batteryState("something new")).toBe("something new");
  });
  it("shows a time only when macOS has an estimate", () => {
    expect(batteryTime("5:42")).toBe("5 giờ 42 phút");
    expect(batteryTime("0:07")).toBe("7 phút");
    expect(batteryTime("2:00")).toBe("2 giờ");
    expect(batteryTime("0:00")).toBeNull();
    expect(batteryTime("")).toBeNull();
  });
  it("prefers the internal battery over a UPS", () => {
    const ups = { percent: 100, status: "charged", time_left: "", health: "", cycle_count: 0, capacity: 0 };
    const own = { ...ups, cycle_count: 143, capacity: 94 };
    expect(mainBattery([ups, own])).toBe(own);
    expect(mainBattery([ups])).toBe(ups);
    expect(mainBattery(null)).toBeUndefined();
  });
});

describe("overview numbers", () => {
  it("prefers an internal disk and adds up every network interface", () => {
    const disk = { mount: "/", device: "a", used: 1, total: 2, used_percent: 50, fstype: "apfs", external: true, smart_status: "" };
    const own = { ...disk, external: false };
    expect(mainDisk([disk, own])).toBe(own);
    expect(mainDisk([disk])).toBe(disk);
    expect(mainDisk(null)).toBeUndefined();
    expect(networkRates([{ name: "a", rx_rate_mbs: 1, tx_rate_mbs: 2 }, { name: "b", rx_rate_mbs: 3, tx_rate_mbs: 0 }])).toEqual({ rx: 4, tx: 2 });
    expect(networkRates(null)).toEqual({ rx: 0, tx: 0 });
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
