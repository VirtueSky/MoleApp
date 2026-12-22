import { Channel, invoke, isTauri } from "@tauri-apps/api/core";
import { mockAnalyze, mockApps, mockHistory, mockScan, mockStatus } from "./mock";
import type { AnalyzeResult, HistoryResult, InstalledApp, ScanPlan, StatusSnapshot } from "./types";

/** True in a plain browser, where every value is sample data. */
export const isDemo = !isTauri();

const call = <T,>(command: string, sample: T, args?: Record<string, unknown>): Promise<T> =>
  isDemo ? Promise.resolve(sample) : invoke<T>(command, args);

export const listApps = () => call<InstalledApp[]>("list_apps", mockApps);
export const getHistory = () => call<HistoryResult>("get_history", mockHistory);
export const analyzeHome = () => call<AnalyzeResult>("analyze_home", mockAnalyze);

/** The engine has no structured clean scan yet, so a real build must refuse. */
export async function scanClean(): Promise<ScanPlan> {
  if (!isDemo) throw new Error("Chưa hỗ trợ: engine cần bản vá scan có cấu trúc.");
  return mockScan;
}

export function watchStatus(onValue: (s: StatusSnapshot) => void, onError: (e: string) => void): () => void {
  if (isDemo) {
    let tick = 0;
    onValue(mockStatus(tick));
    const timer = setInterval(() => onValue(mockStatus(++tick)), 1000);
    return () => clearInterval(timer);
  }
  let active = true;
  const channel = new Channel<StatusSnapshot>();
  channel.onmessage = s => { if (active) onValue(s); };
  invoke("watch_status", { channel }).catch(e => { if (active) onError(String(e)); });
  return () => { active = false; void invoke("stop_status"); };
}
