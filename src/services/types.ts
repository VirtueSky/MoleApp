// Subset of the JSON that Mole prints. Field names match the engine.
export interface StatusSnapshot {
  host: string;
  uptime: string;
  health_score: number;
  health_score_msg: string;
  hardware: { model: string; cpu_model: string; total_ram: string; os_version: string };
  cpu: {
    usage: number; per_core: number[] | null; per_core_estimated: boolean; load1: number; load5: number; load15: number;
    core_count: number; p_core_count: number; e_core_count: number;
  };
  /** An empty `pressure` or a zero `cached` means not measured. */
  memory: {
    used: number; total: number; available: number; used_percent: number; cached: number;
    swap_used: number; swap_total: number; pressure: string;
  };
  disks: DiskStatus[] | null;
  /** MB/s */
  disk_io: { read_rate: number; write_rate: number };
  batteries: BatteryStatus[] | null;
  /** Zero means the Mac did not report it. `battery_power` is positive while discharging. */
  thermal: { battery_temp: number; adapter_power: number; battery_power: number };
  network: { name: string; rx_rate_mbs: number; tx_rate_mbs: number }[] | null;
  trash_size: number;
  top_processes: { pid: number; name: string; cpu: number; memory_bytes?: number }[] | null;
}

export interface DiskStatus {
  mount: string; device: string; used: number; total: number; used_percent: number; fstype: string;
  external: boolean; smart_status: string; purgeable?: number;
}
/** `capacity` is the maximum charge as a percentage of the original; zero means unknown. */
export interface BatteryStatus {
  percent: number; status: string; time_left: string; health: string; cycle_count: number; capacity: number;
}

/** `app` is the bundle the process runs from. */
export interface MemoryProcess { pid: number; name: string; app: string | null; bytes: number }

export interface AnalyzeEntry { name: string; path: string; size: number; is_dir: boolean }
export interface AnalyzeResult { path: string; scan_status: string; total_size: number; entries: AnalyzeEntry[] | null }

export interface InstalledApp {
  name: string; bundle_id: string; source: string; uninstall_name: string; path: string; size: string;
}

export interface HistorySession {
  command: string; run_id: string; started_at: string; ended_at: string; items: number; size: string;
  actions: { removed: number; trashed: number; skipped: number; failed: number; rebuilt: number; other: number };
}
export interface HistoryResult { sessions: HistorySession[] }

// Contract with src-tauri/src/plan.rs and commands.rs.
export type Module = "clean" | "purge" | "installer" | "uninstall";
export type Risk = "low" | "medium";
export interface ScanItem {
  id: number; path: string; displayPath: string; category: string; label: string; bytes: number | null;
  risk: Risk; deletable: boolean; selected: boolean; deletionMode: "trash" | "permanent";
}
export interface Note { code: string; text: string }
export interface ScanPlan { schemaVersion: 1; scanId: string; complete: boolean; notes: Note[]; items: ScanItem[] }
export interface Report {
  removed: number; removedBytes: number; hasUnknownSize: boolean; permanent: boolean; complete: boolean; cancelled?: boolean;
  kept: { displayPath: string; reason: string }[]; notes: Note[];
}
export interface Progress { count: number; bytes: number; text: string | null }

export interface OptimizeTask { id: string; name: string; description: string; needsAdmin: boolean }
export type Outcome = "applied" | "unchanged" | "skipped" | "unavailable" | "attention" | "failed";
export interface OptimizeResult { results: { id: string; outcome: Outcome; detail: string }[]; cancelled: boolean }

export interface MenuSettings { menuBar: boolean; openAtLogin: boolean }

export interface UpdateInfo { version: string }
export interface DownloadProgress { done: number; total: number | null }
