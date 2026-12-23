import { useEffect, useState } from "react";
import { checkUpdate, errorText, installUpdate, isDemo, openPage } from "../services/engine";
import { formatBytes } from "../services/format";
import type { DownloadProgress } from "../services/types";

type State =
  | { name: "unknown" | "checking" | "current" }
  | { name: "available"; version: string; message?: string }
  | { name: "installing"; version: string; progress?: DownloadProgress }
  | { name: "error"; message: string };

export interface UpdateControl { state: State; check: () => void; install: () => void }

/** Looks for a new version once at launch. Nothing is installed until the user asks. */
export function useUpdate(): UpdateControl {
  const [state, setState] = useState<State>({ name: "unknown" });
  async function check(quiet: boolean) {
    setState({ name: "checking" });
    try {
      const found = await checkUpdate();
      setState(found ? { name: "available", version: found.version } : { name: "current" });
    } catch (e) { setState(quiet ? { name: "unknown" } : { name: "error", message: errorText(e) }); }
  }
  useEffect(() => { void check(true); }, []);
  async function install() {
    if (state.name !== "available") return;
    const { version } = state;
    setState({ name: "installing", version });
    try {
      await installUpdate(version, progress => setState({ name: "installing", version, progress }));
      if (isDemo) setState({ name: "available", version, message: "Đây là bản xem thử, không có gì được cài." });
    } catch (e) { setState({ name: "available", version, message: errorText(e) }); }
  }
  return { state, check: () => void check(false), install: () => void install() };
}

function describe(state: State): string {
  switch (state.name) {
    case "unknown": return "Tải từ các bản phát hành trên GitHub";
    case "checking": return "Đang kiểm tra…";
    case "current": return "Bạn đang dùng bản mới nhất";
    case "error": return state.message;
    case "available": return state.message ?? `Có bản ${state.version}. App sẽ tự mở lại sau khi cập nhật.`;
    case "installing": {
      const { done, total } = state.progress ?? { done: 0, total: null };
      if (total && done >= total) return "Đang kiểm tra chữ ký và cài đặt…";
      return `Đang tải bản ${state.version}… ${formatBytes(done)}${total ? ` / ${formatBytes(total)}` : ""}`;
    }
  }
}

export function UpdateRow({ update: { state, check, install } }: { update: UpdateControl }) {
  const problem = state.name === "error" || (state.name === "available" && state.message !== undefined);
  return (
    <div className="row">
      <span className="flex-1"><b className="block">Cập nhật</b>
        <span role="status" className={problem ? undefined : "muted"} style={problem ? { color: "var(--warn)" } : undefined}>{describe(state)}</span></span>
      <button className="pill" onClick={() => void openPage("releases")}>Xem trên GitHub</button>
      {state.name === "available" ? <button className="pill primary" onClick={install}>Cập nhật</button>
        : <button className="pill" disabled={state.name === "checking" || state.name === "installing"} onClick={check}>Kiểm tra</button>}
    </div>
  );
}
