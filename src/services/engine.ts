import { Channel, invoke, isTauri } from "@tauri-apps/api/core";
import * as mock from "./mock";
import type { AnalyzeResult, HistoryResult, InstalledApp, Module, OptimizeResult, OptimizeTask, Progress, Report, ScanPlan, StatusSnapshot, UpdateInfo, DownloadProgress } from "./types";

/** True in a plain browser, where every value is sample data. */
export const isDemo = !isTauri();

type OnProgress = (progress: Progress) => void;

function call<T, P = Progress>(command: string, sample: () => T, args: Record<string, unknown> = {}, onProgress?: (progress: P) => void): Promise<T> {
  if (isDemo) return new Promise(done => setTimeout(() => done(sample()), 300));
  if (onProgress) {
    const progress = new Channel<P>();
    progress.onmessage = onProgress;
    return invoke<T>(command, { ...args, progress });
  }
  return invoke<T>(command, args);
}

export const listApps = () => call<InstalledApp[]>("list_apps", () => mock.mockApps);
export const getHistory = () => call<HistoryResult>("get_history", () => mock.mockHistory);
export const analyze = (path?: string) => call<AnalyzeResult>("analyze", () => mock.mockAnalyze(path), { path: path ?? null });
export const trashItem = (path: string) => call<Report>("trash", () => mock.mockTrash(path), { path }, () => {});

export const scan = (module: Module, target: string | undefined, onProgress: OnProgress) =>
  call<ScanPlan>("scan", () => mock.mockScan(module), { module, target: target ?? null }, onProgress);
export const apply = (module: Module, plan: ScanPlan, ids: number[], onProgress: OnProgress) =>
  call<Report>("apply", () => mock.mockReport(plan, ids), { module, scanId: plan.scanId, ids }, onProgress);
export const cancelJob = () => call<void>("cancel", () => undefined);

export const optimizeTasks = () => call<OptimizeTask[]>("optimize_tasks", () => mock.mockTasks);
export const optimize = (tasks: string[], onProgress: OnProgress) =>
  call<OptimizeResult>("optimize", () => mock.mockOptimize(tasks), { tasks }, onProgress);

export const reveal = (path: string) => call<void>("reveal", () => undefined, { path });
export const hasFullDiskAccess = () => call<boolean>("full_disk_access", () => false);
export const openPage = (page: "full-disk-access" | "releases") => call<void>("open_page", () => undefined, { page });

export const checkUpdate = () => call<UpdateInfo | null>("check_update", () => mock.mockUpdate);
/** The app restarts when this succeeds. */
export const installUpdate = (version: string, onProgress: (progress: DownloadProgress) => void) =>
  call<void, DownloadProgress>("install_update", () => undefined, { version }, onProgress);

const errors: Record<string, string> = {
  busy: "Một tác vụ khác đang chạy. Hãy đợi tác vụ đó xong rồi thử lại.",
  cancelled: "Đã dừng quét.",
  stale_scan: "Kết quả quét không còn dùng được. Hãy quét lại.",
  invalid_selection: "Lựa chọn không hợp lệ. Hãy quét lại.",
  stale_update: "Bản cập nhật đã thay đổi. Hãy kiểm tra lại.",
  unknown_path: "Mục này không còn trong danh sách. Hãy tải lại.",
};
export function errorText(error: unknown): string {
  const text = error instanceof Error ? error.message : String(error);
  if (text.startsWith("timeout")) return "Engine chạy quá lâu nên đã bị dừng.";
  if (text.startsWith("update_failed")) return `Không cập nhật được. Hãy kiểm tra mạng rồi thử lại. (${text.slice("update_failed: ".length)})`;
  return errors[text] ?? `Engine báo lỗi. ${text}`;
}

export function watchStatus(onValue: (s: StatusSnapshot) => void, onError: (e: string) => void): () => void {
  if (isDemo) {
    let tick = 0;
    onValue(mock.mockStatus(tick));
    const timer = setInterval(() => onValue(mock.mockStatus(++tick)), 1000);
    return () => clearInterval(timer);
  }
  let active = true;
  const channel = new Channel<StatusSnapshot>();
  channel.onmessage = s => { if (active) onValue(s); };
  invoke("watch_status", { channel }).catch(e => { if (active) onError(String(e)); });
  return () => { active = false; void invoke("stop_status"); };
}
