import type { BatteryStatus, DiskStatus, ScanItem, StatusSnapshot } from "./types";

/** Decimal units, matching Finder. */
export const formatBytes = (bytes: number | null) => format(bytes, 1000);
/** Binary units, matching Activity Monitor and the size Apple gives for memory. */
export const formatMemory = (bytes: number | null) => format(bytes, 1024);

function format(bytes: number | null, step: number): string {
  if (bytes === null) return "Chưa rõ";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let value = bytes;
  let unit = 0;
  while (value >= step && unit < units.length - 1) { value /= step; unit++; }
  return `${unit === 0 || value >= 100 ? Math.round(value) : value.toFixed(1)} ${units[unit]}`;
}

const batteryStates: Record<string, string> = {
  charging: "Đang sạc", discharging: "Đang dùng pin", charged: "Đã sạc đầy",
  "finishing charge": "Sắp sạc đầy", "ac attached": "Đang cắm nguồn, không sạc",
};
/** The engine passes on the wording of `pmset`; unknown wording is shown as is. */
export const batteryState = (status: string) =>
  !status || status === "Unknown" ? "Chưa rõ" : batteryStates[status.toLowerCase()] ?? status;

/** Time until empty or full, or null while macOS has no estimate. */
export function batteryTime(left: string): string | null {
  const match = /^(\d+):(\d{2})$/.exec(left);
  if (!match) return null;
  const [hours, minutes] = [Number(match[1]), Number(match[2])];
  if (hours + minutes === 0) return null;
  return [hours && `${hours} giờ`, minutes && `${minutes} phút`].filter(Boolean).join(" ");
}

/** The Mac's own battery. A UPS is listed too, but without cycles or capacity. */
export const mainBattery = (batteries: BatteryStatus[] | null) =>
  batteries?.find(b => b.cycle_count > 0 || b.capacity > 0) ?? batteries?.[0];

export const mainDisk = (disks: DiskStatus[] | null) => disks?.find(d => !d.external) ?? disks?.[0];

/** MB/s over all interfaces. */
export const networkRates = (network: StatusSnapshot["network"]) => ({
  rx: network?.reduce((n, i) => n + i.rx_rate_mbs, 0) ?? 0,
  tx: network?.reduce((n, i) => n + i.tx_rate_mbs, 0) ?? 0,
});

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
