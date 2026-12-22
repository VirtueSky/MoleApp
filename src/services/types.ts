// Subset of the JSON that Mole prints. Field names match the engine.
export interface StatusSnapshot {
  host: string;
  uptime: string;
  health_score: number;
  health_score_msg: string;
  hardware: { model: string; cpu_model: string; total_ram: string; os_version: string };
  cpu: { usage: number; load1: number; core_count: number };
  memory: { used: number; total: number; used_percent: number; pressure: string };
  disks: { mount: string; used: number; total: number; used_percent: number; external: boolean }[] | null;
  network: { name: string; rx_rate_mbs: number; tx_rate_mbs: number }[] | null;
  trash_size: number;
  top_processes: { pid: number; name: string; cpu: number; memory_bytes?: number }[] | null;
}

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

// CleanMac contract for the engine patch (schemaVersion 1).
export type Risk = "low" | "medium" | "high";
export interface ScanItem {
  id: string; category: string; label: string; displayPath: string; bytes: number | null;
  risk: Risk; requiresElevation: boolean; deletionMode: "trash" | "permanent";
}
export interface ScanPlan { schemaVersion: 1; scanId: string; items: ScanItem[] }
