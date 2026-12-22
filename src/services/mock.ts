import type { AnalyzeResult, HistoryResult, InstalledApp, ScanPlan, StatusSnapshot } from "./types";

const GB = 1e9;
const MB = 1e6;

export function mockStatus(tick: number): StatusSnapshot {
  const wave = Math.sin(tick / 3);
  return {
    host: "MacBook Pro", uptime: "3d 4h", health_score: 92, health_score_msg: "Hệ thống hoạt động tốt",
    hardware: { model: "MacBook Pro 14-inch", cpu_model: "Apple M4 Pro", total_ram: "24GB", os_version: "macOS 27" },
    cpu: { usage: 24 + wave * 9, load1: 2.4, core_count: 12 },
    memory: { used: 14.8 * GB, total: 24 * GB, used_percent: 61.7 + wave, pressure: "normal" },
    disks: [{ mount: "/", used: 338 * GB, total: 494 * GB, used_percent: 68.4, external: false }],
    network: [{ name: "en0", rx_rate_mbs: 3.2 + wave, tx_rate_mbs: 0.6 }],
    trash_size: 1.8 * GB,
    top_processes: [
      { pid: 812, name: "Xcode", cpu: 38.2, memory_bytes: 3.1 * GB },
      { pid: 640, name: "Safari", cpu: 12.6, memory_bytes: 1.7 * GB },
      { pid: 233, name: "WindowServer", cpu: 8.1, memory_bytes: 0.6 * GB },
    ],
  };
}

export const mockScan: ScanPlan = {
  schemaVersion: 1, scanId: "demo",
  items: [
    { id: "1", category: "Ứng dụng", label: "Bộ nhớ đệm Slack", displayPath: "~/Library/Caches/com.tinyspeck.slackmacgap", bytes: 1.24 * GB, risk: "low", requiresElevation: false, deletionMode: "permanent" },
    { id: "2", category: "Ứng dụng", label: "Bộ nhớ đệm Spotify", displayPath: "~/Library/Caches/com.spotify.client", bytes: 2.1 * GB, risk: "low", requiresElevation: false, deletionMode: "permanent" },
    { id: "3", category: "Trình duyệt", label: "Bộ nhớ đệm Chrome", displayPath: "~/Library/Caches/Google/Chrome", bytes: 890 * MB, risk: "low", requiresElevation: false, deletionMode: "permanent" },
    { id: "4", category: "Nhà phát triển", label: "Xcode DerivedData", displayPath: "~/Library/Developer/Xcode/DerivedData", bytes: 7.6 * GB, risk: "medium", requiresElevation: false, deletionMode: "permanent" },
    { id: "5", category: "Nhà phát triển", label: "Bộ nhớ đệm npm", displayPath: "~/.npm/_cacache", bytes: 640 * MB, risk: "low", requiresElevation: false, deletionMode: "permanent" },
    { id: "6", category: "Hệ thống", label: "Nhật ký hệ thống", displayPath: "/private/var/log", bytes: null, risk: "medium", requiresElevation: true, deletionMode: "permanent" },
  ],
};

export const mockAnalyze: AnalyzeResult = {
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
