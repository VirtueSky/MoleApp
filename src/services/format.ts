import type { ScanItem } from "./types";

/** Decimal units, matching Finder. */
export function formatBytes(bytes: number | null): string {
  if (bytes === null) return "Chưa rõ";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let value = bytes;
  let unit = 0;
  while (value >= 1000 && unit < units.length - 1) { value /= 1000; unit++; }
  return `${unit === 0 || value >= 100 ? Math.round(value) : value.toFixed(1)} ${units[unit]}`;
}

/** Low-risk items the engine itself would pick start selected. */
export const defaultSelection = (items: ScanItem[]): Set<number> =>
  new Set(items.filter(i => i.selected && i.deletable && i.risk === "low").map(i => i.id));

export function summarize(items: ScanItem[], selected: ReadonlySet<number>) {
  const chosen = items.filter(i => selected.has(i.id));
  return {
    count: chosen.length,
    bytes: chosen.reduce((sum, i) => sum + (i.bytes ?? 0), 0),
    hasUnknownSize: chosen.some(i => i.bytes === null),
    permanent: chosen.filter(i => i.deletionMode === "permanent").length,
  };
}

export const sizeText = (total: { bytes: number; hasUnknownSize: boolean }) =>
  total.hasUnknownSize && total.bytes === 0 ? "chưa rõ dung lượng" : `${total.hasUnknownSize ? "ít nhất " : ""}${formatBytes(total.bytes)}`;

export interface Group { key: string; label: string; items: ScanItem[]; bytes: number }

/** Categories in engine order; inside each, rows that share a label, largest first. */
export function groupItems(items: ScanItem[]): { category: string; groups: Group[] }[] {
  const categories = new Map<string, Map<string, Group>>();
  for (const item of items) {
    const groups = categories.get(item.category) ?? new Map<string, Group>();
    categories.set(item.category, groups);
    // Locked rows stay apart, so a group is either selectable or not.
    const label = item.displayPath.startsWith("~/.Trash/") ? "Thùng rác" : item.label;
    const key = `${item.category}/${label}/${item.deletable}`;
    const group = groups.get(key) ?? { key, label, items: [], bytes: 0 };
    group.items.push(item);
    group.bytes += item.bytes ?? 0;
    groups.set(key, group);
  }
  return [...categories].map(([category, groups]) => ({
    category,
    groups: [...groups.values()].sort((a, b) => b.bytes - a.bytes),
  }));
}
