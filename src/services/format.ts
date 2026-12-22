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

/** Only low-risk items that need no admin rights start selected. */
export function defaultSelection(items: ScanItem[]): Set<string> {
  return new Set(items.filter(i => i.risk === "low" && !i.requiresElevation).map(i => i.id));
}

export function summarize(items: ScanItem[], selected: ReadonlySet<string>) {
  const chosen = items.filter(i => selected.has(i.id));
  return {
    count: chosen.length,
    bytes: chosen.reduce((sum, i) => sum + (i.bytes ?? 0), 0),
    hasUnknownSize: chosen.some(i => i.bytes === null),
    permanent: chosen.filter(i => i.deletionMode === "permanent").length,
  };
}
