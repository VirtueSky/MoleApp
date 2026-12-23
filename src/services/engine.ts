import { Channel, invoke, isTauri } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import * as mock from "./mock";
import type { AnalyzeResult, HistoryResult, InstalledApp, MemoryProcess, MenuSettings, Module, OptimizeResult, OptimizeTask, Progress, Report, ScanPlan, StatusSnapshot, UpdateInfo, DownloadProgress } from "./types";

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
export const listProcesses = () => call<MemoryProcess[]>("list_processes", mock.mockProcesses);
const icons = new Map<string, Promise<string | null>>();
/** The real icon of an app that an earlier list showed; null if there is none. */
export function appIcon(path: string): Promise<string | null> {
  let icon = icons.get(path);
  if (!icon) {
    icon = call<string | null>("app_icon", () => mock.mockIcon(path), { path }).catch(() => { icons.delete(path); return null; });
    icons.set(path, icon);
  }
  return icon;
}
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

export const menuSettings = () => call<MenuSettings>("menu_settings", () => ({ menuBar: true, openAtLogin: false }));
export const setMenuBar = (on: boolean) => call<void>("set_menu_bar", () => undefined, { on });
export const setOpenAtLogin = (on: boolean) => call<void>("set_open_at_login", () => undefined, { on });

/** True in the menu bar panel, which loads the same page as the main window. */
export const isMenuPanel = () => isDemo ? location.hash === "#menu" : getCurrentWindow().label === "menu";
export const openMain = (page?: string) => call<void>("open_main", () => undefined, { page: page ?? null });
export const closePanel = () => call<void>("close_panel", () => undefined);
export const quitApp = () => call<void>("quit", () => undefined);
/** Reports the page the panel asked the main window to show. */
export function onOpenPage(open: (page: string) => void): () => void {
  if (isDemo) return () => {};
  const listening = getCurrentWindow().listen<string>("open", e => open(e.payload));
  return () => { void listening.then(stop => stop()); };
}

/** Reports now and after every change whether this window can be seen. */
export function watchVisible(onChange: (visible: boolean) => void): () => void {
  let active = true;
  let shown = isDemo;
  const report = () => { if (active) onChange(shown && !document.hidden); };
  document.addEventListener("visibilitychange", report);
  let listening: Promise<() => void> | undefined;
  if (isDemo) report();
  else {
    // menu.rs hides windows instead of closing them, and says so.
    const page = getCurrentWindow();
    listening = page.listen<boolean>("visible", e => { shown = e.payload; report(); });
    listening.then(() => page.isVisible()).then(visible => { shown = visible; report(); }).catch(console.error);
  }
  return () => {
    active = false;
    document.removeEventListener("visibilitychange", report);
    void listening?.then(stop => stop());
  };
}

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
