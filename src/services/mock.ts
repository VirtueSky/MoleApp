import type { UpdateInfo, AnalyzeResult, HistoryResult, InstalledApp, MemoryProcess, Module, OptimizeResult, OptimizeTask, Report, ScanItem, ScanPlan, StatusSnapshot } from "./types";

const GB = 1e9;
const GiB = 1024 ** 3;
const MB = 1e6;

export function mockStatus(tick: number): StatusSnapshot {
  const wave = Math.sin(tick / 3);
  return {
    host: "MacBook Pro", uptime: "3d 4h", health_score: 92, health_score_msg: "Hệ thống hoạt động tốt",
    hardware: { model: "MacBook Pro 14-inch", cpu_model: "Apple M4 Pro", total_ram: "24GB", os_version: "macOS 27" },
    cpu: {
      usage: 24 + wave * 9, per_core: Array.from({ length: 12 }, (_, i) => 24 + 22 * Math.sin(tick / 3 + i)), per_core_estimated: false,
      load1: 2.4, load5: 2.9, load15: 3.1, core_count: 12, p_core_count: 8, e_core_count: 4,
    },
    memory: {
      used: 14.8 * GiB, total: 24 * GiB, available: 9.2 * GiB, used_percent: 61.7 + wave, cached: 5.3 * GiB,
      swap_used: 0.4 * GiB, swap_total: 2 * GiB, pressure: "normal",
    },
    disks: [
      { mount: "/", device: "/dev/disk3s1s1", used: 338 * GB, total: 494 * GB, used_percent: 68.4, fstype: "apfs", external: false, smart_status: "verified", purgeable: 21 * GB },
      { mount: "/Volumes/Backup", device: "/dev/disk5s1", used: 1210 * GB, total: 2000 * GB, used_percent: 60.5, fstype: "apfs", external: true, smart_status: "unsupported" },
    ],
    disk_io: { read_rate: 12.4 + wave * 6, write_rate: 4.1 - wave * 2 },
    batteries: [{ percent: 78, status: "discharging", time_left: "5:42", health: "Good", cycle_count: 143, capacity: 94 }],
    thermal: { battery_temp: 31.2, adapter_power: 0, battery_power: 11.8 },
    network: [{ name: "en0", rx_rate_mbs: 3.2 + wave, tx_rate_mbs: 0.6 }],
    trash_size: 1.8 * GB,
    top_processes: [
      { pid: 812, name: "Xcode", cpu: 38.2, memory_bytes: 3.1 * GiB },
      { pid: 640, name: "Safari", cpu: 12.6, memory_bytes: 1.7 * GiB },
      { pid: 233, name: "WindowServer", cpu: 8.1, memory_bytes: 0.6 * GiB },
    ],
  };
}

const running: [name: string, app: string | null, megabytes: number][] = [
  ["Xcode", "/Applications/Xcode.app", 3174], ["Google Chrome Helper (Renderer)", "/Applications/Google Chrome.app", 1420],
  ["Safari", "/Applications/Safari.app", 1240], ["Figma", "/Applications/Figma.app", 986], ["WindowServer", null, 640],
  ["Slack Helper (Renderer)", "/Applications/Slack.app", 612], ["Google Chrome", "/Applications/Google Chrome.app", 540],
  ["Finder", "/System/Library/CoreServices/Finder.app", 212], ["Slack", "/Applications/Slack.app", 188], ["mds_stores", null, 164],
  ["Mail", "/System/Applications/Mail.app", 141], ["Notes", "/System/Applications/Notes.app", 96], ["Dock", "/System/Library/CoreServices/Dock.app", 74],
  ["coreaudiod", null, 38], ["launchd", null, 21], ["zsh", null, 4],
];
export const mockProcesses = (): MemoryProcess[] => running.map(([name, app, size], i) => ({ pid: 300 + i * 37, name, app, bytes: size * MB }));
/** A coloured tile in place of the real icon. */
export function mockIcon(path: string): string {
  const name = path.split("/").at(-1) ?? "";
  const hue = [...name].reduce((sum, c) => sum + c.charCodeAt(0) * 7, 0) % 360;
  return `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 28 28"><rect x="2" y="2" width="24" height="24" rx="6" fill="hsl(${hue} 65% 45%)"/><text x="14" y="19" text-anchor="middle" font-family="sans-serif" font-size="14" font-weight="700" fill="white">${name[0]}</text></svg>`)}`;
}

type Row = [category: string, label: string, path: string, bytes: number | null, over?: Partial<ScanItem>];
const samples: Record<Module, Row[]> = {
  clean: [
    ["User essentials", "User app cache", "~/Library/Caches/com.tinyspeck.slackmacgap", 1.24 * GB],
    ["User essentials", "User app cache", "~/Library/Caches/Figma", 310 * MB],
    ["User essentials", "old-video.mov", "~/.Trash/old-video.mov", 1.8 * GB, { risk: "medium" }],
    ["Browsers", "Chrome cache", "~/Library/Caches/Google/Chrome/Default/Cache", 890 * MB],
    ["Developer tools", "Xcode derived data", "~/Library/Developer/Xcode/DerivedData/App-abc", 7.6 * GB],
    ["Developer tools", "npm cache", "~/.npm/_cacache", 640 * MB],
    ["App leftovers", "com.example.removed", "~/Library/Caches/com.example.removed", 45 * MB, { risk: "medium" }],
    ["Browsers", "Chrome old versions", "/Applications/Google Chrome.app/Contents/Frameworks/140", 520 * MB, { deletable: false, selected: false }],
  ],
  purge: [
    ["~/Developer/shop", "node_modules", "~/Developer/shop/node_modules", 1.1 * GB],
    ["~/Developer/shop", ".next", "~/Developer/shop/.next", 240 * MB],
    ["~/Developer/engine", "target", "~/Developer/engine/target", 3.4 * GB],
  ],
  installer: [
    ["Downloads", "Figma.dmg", "~/Downloads/Figma.dmg", 210 * MB, { risk: "medium", selected: false }],
    ["Desktop", "Xcode_27.xip", "~/Desktop/Xcode_27.xip", 3.1 * GB, { risk: "medium", selected: false }],
  ],
  uninstall: [
    ["app", "Slack", "/Applications/Slack.app", 298 * MB],
    ["leftover", "com.tinyspeck.slackmacgap", "~/Library/Caches/com.tinyspeck.slackmacgap", 1.24 * GB],
    ["data", "com.tinyspeck.slackmacgap", "~/Library/Containers/com.tinyspeck.slackmacgap", null, { risk: "medium" }],
    ["system", "com.slack.helper", "/Library/LaunchDaemons/com.slack.helper.plist", 4000, { deletable: false, selected: false }],
  ],
};
export const mockScan = (module: Module): ScanPlan => ({
  schemaVersion: 1, scanId: "demo", complete: true, notes: module === "uninstall" ? [{ code: "running", text: "" }] : [],
  items: samples[module].map(([category, label, displayPath, bytes, over], id) => ({
    id, path: displayPath, displayPath, category, label, bytes, risk: "low", deletable: true, selected: true,
    deletionMode: module === "clean" || module === "purge" ? "permanent" : "trash", ...over,
  })),
});
export function mockReport(plan: ScanPlan, ids: number[]): Report {
  const chosen = plan.items.filter(i => ids.includes(i.id));
  const [kept, ...gone] = chosen.length > 1 ? chosen : [undefined, ...chosen];
  return {
    removed: gone.length, removedBytes: gone.reduce((n, i) => n + (i?.bytes ?? 0), 0), hasUnknownSize: false,
    permanent: chosen[0]?.deletionMode === "permanent", complete: true, cancelled: false, notes: [],
    kept: kept ? [{ displayPath: kept.displayPath, reason: "changed" }] : [],
  };
}
export const mockTrash = (_path: string): Report =>
  ({ removed: 1, removedBytes: 1 * GB, hasUnknownSize: false, permanent: false, complete: true, kept: [], notes: [] });

export const mockUpdate: UpdateInfo = { version: "9.9.9" };

export const mockTasks: OptimizeTask[] = [
  { id: "cache_refresh", name: "Finder Cache Refresh", description: "", needsAdmin: false },
  { id: "saved_state_cleanup", name: "App State Cleanup", description: "", needsAdmin: false },
  { id: "login_items_audit", name: "Login Items", description: "", needsAdmin: false },
  { id: "network_optimization", name: "Network Cache Refresh", description: "", needsAdmin: true },
];
export const mockOptimize = (tasks: string[]): OptimizeResult =>
  ({ cancelled: false, results: tasks.map((id, i) => ({ id, outcome: i ? "unchanged" : "applied", detail: "Xem thử, chưa thay đổi gì" })) });

export const mockAnalyze = (path = "~"): AnalyzeResult => path === "~" ? home : {
  path, scan_status: "complete", total_size: 21 * GB,
  entries: [
    { name: "Project", path: `${path}/Project`, size: 20 * GB, is_dir: true },
    { name: "archive.zip", path: `${path}/archive.zip`, size: 1 * GB, is_dir: false },
  ],
};
const home: AnalyzeResult = {
  path: "~", scan_status: "complete", total_size: 212 * GB,
  entries: [
    { name: "Library", path: "~/Library", size: 86 * GB, is_dir: true },
    { name: "Developer", path: "~/Developer", size: 58 * GB, is_dir: true },
    { name: "Movies", path: "~/Movies", size: 34 * GB, is_dir: true },
    { name: "Downloads", path: "~/Downloads", size: 21 * GB, is_dir: true },
    { name: "Documents", path: "~/Documents", size: 13 * GB, is_dir: true },
  ],
};

export const mockApps: InstalledApp[] = [
  { name: "Xcode", bundle_id: "com.apple.dt.Xcode", source: "App", uninstall_name: "Xcode", path: "/Applications/Xcode.app", size: "12.4GB" },
  { name: "Figma", bundle_id: "com.figma.Desktop", source: "Homebrew", uninstall_name: "figma", path: "/Applications/Figma.app", size: "412MB" },
  { name: "Slack", bundle_id: "com.tinyspeck.slackmacgap", source: "App", uninstall_name: "Slack", path: "/Applications/Slack.app", size: "298MB" },
];

const actions = { removed: 0, trashed: 0, skipped: 0, failed: 0, rebuilt: 0, other: 0 };
export const mockHistory: HistoryResult = {
  sessions: [
    { command: "clean", run_id: "a", started_at: "2026-12-21 09:12:04", ended_at: "2026-12-21 09:13:10", items: 48, size: "6.2GB", actions: { ...actions, removed: 48, skipped: 3 } },
    { command: "uninstall", run_id: "b", started_at: "2026-12-18 20:40:51", ended_at: "2026-12-18 20:41:07", items: 9, size: "512MB", actions: { ...actions, trashed: 9 } },
  ],
};
