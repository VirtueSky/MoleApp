import { useCallback, useRef, useState } from "react";
import { version } from "../../package.json";
import { AppWindow, ArrowLeft, ChevronRight, File, Folder, FolderSearch, Search, Trash2 } from "lucide-react";
import { Loaded, Meter, Notice, Page } from "../components/ui";
import { analyze, errorText, getHistory, listApps, openPage, reveal, trashItem } from "../services/engine";
import { formatBytes } from "../services/format";
import type { AnalyzeEntry, AnalyzeResult, InstalledApp, Report } from "../services/types";
import { useDiskAccess } from "./Modules";
import { PlanFlow, ReportCard } from "./PlanFlow";

export function Disk() {
  // Folders from home down to the open one.
  const [trail, setTrail] = useState<AnalyzeEntry[]>([]);
  const [reload, setReload] = useState(0);
  const current = trail.at(-1)?.path;
  // `reload` makes a new function, which loads the folder again.
  const load = useCallback(() => analyze(current), [current, reload]);
  return (
    <Page title="Phân tích ổ đĩa" subtitle={trail.length ? trail.map(e => e.name).join(" › ") : "Những thư mục chiếm nhiều dung lượng nhất"}
      action={trail.length > 0 && <button className="pill" onClick={() => setTrail(trail.slice(0, -1))}><ArrowLeft size={15} />Lên một cấp</button>}>
      <Loaded load={load}>{result => (
        <DiskList result={result} onOpen={entry => setTrail([...trail, entry])} onChanged={() => setReload(n => n + 1)} />
      )}</Loaded>
    </Page>
  );
}

function DiskList({ result, onOpen, onChanged }: { result: AnalyzeResult; onOpen: (e: AnalyzeEntry) => void; onChanged: () => void }) {
  const [target, setTarget] = useState<AnalyzeEntry>();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<{ report?: Report; error?: string }>({});
  const dialog = useRef<HTMLDialogElement>(null);
  const entries = result.entries ?? [];
  async function remove(entry: AnalyzeEntry) {
    dialog.current?.close();
    setBusy(true); setProblem({});
    try {
      const report = await trashItem(entry.path);
      if (report.removed > 0) onChanged(); else setProblem({ report });
    } catch (e) { setProblem({ error: errorText(e) }); }
    finally { setBusy(false); }
  }
  return <>
    {result.scan_status !== "complete" && <p className="mb-3" style={{ color: "var(--warn)" }}>Kết quả chưa đầy đủ: một số thư mục không đọc được.</p>}
    {busy && <p role="status" className="mb-3">Đang chuyển vào Thùng rác…</p>}
    {problem.error && <p role="status" className="mb-3" style={{ color: "var(--danger)" }}>{problem.error}</p>}
    {problem.report && <div className="mb-3"><ReportCard report={problem.report} /></div>}
    {entries.length === 0 ? <Notice>Thư mục này trống.</Notice> : (
      <div className="card solid overflow-hidden">
        {entries.map(e => (
          <div className="row" key={e.path}>
            <button className="flex min-w-0 flex-1 items-center gap-3 text-left" disabled={!e.is_dir} onClick={() => onOpen(e)}>
              {e.is_dir ? <Folder size={18} className="shrink-0" color="var(--accent)" /> : <File size={18} className="shrink-0" />}
              <span className="w-48 shrink-0 truncate font-medium" title={e.path}>{e.name}</span>
              <span className="flex-1"><Meter value={result.total_size ? (e.size / result.total_size) * 100 : 0} label={e.name} /></span>
              <span className="w-20 text-right font-semibold tabular-nums">{formatBytes(e.size)}</span>
              <ChevronRight size={16} style={{ visibility: e.is_dir ? "visible" : "hidden" }} />
            </button>
            <button className="icon" title="Hiện trong Finder" aria-label={`Hiện ${e.name} trong Finder`} onClick={() => void reveal(e.path)}><FolderSearch size={16} /></button>
            <button className="icon" title="Chuyển vào Thùng rác" aria-label={`Chuyển ${e.name} vào Thùng rác`} disabled={busy}
              onClick={() => { setTarget(e); dialog.current?.showModal(); }}><Trash2 size={16} /></button>
          </div>
        ))}
      </div>
    )}
    <dialog ref={dialog} className="card solid" aria-labelledby="confirm-trash">
      <h2 id="confirm-trash" className="text-lg font-bold break-words">Chuyển “{target?.name}” vào Thùng rác?</h2>
      <p className="mt-2">{formatBytes(target?.size ?? null)}{target?.is_dir && ", gồm mọi thứ bên trong"}. Đây có thể là dữ liệu cá nhân, hãy chắc chắn bạn không cần nữa.</p>
      <p className="mt-2 text-xs break-all muted">{target?.path}</p>
      <div className="mt-6 flex justify-end gap-3">
        <button className="pill" autoFocus onClick={() => dialog.current?.close()}>Hủy</button>
        <button className="pill danger" onClick={() => { if (target) void remove(target); }}>Chuyển vào Thùng rác</button>
      </div>
    </dialog>
  </>;
}

export function Apps() {
  const [query, setQuery] = useState("");
  const [target, setTarget] = useState<InstalledApp>();
  const [reload, setReload] = useState(0);
  const load = useCallback(() => listApps(), [reload]);
  if (target) return (
    <PlanFlow key={target.path} module="uninstall" target={target.path} onDone={() => setReload(n => n + 1)}
      header={<button className="pill mb-4" onClick={() => setTarget(undefined)}><ArrowLeft size={15} />Danh sách ứng dụng</button>}
      text={{
        title: `Gỡ ${target.name}`, subtitle: "Chọn những gì sẽ bị xóa cùng ứng dụng", scanLabel: "Quét", applyLabel: "Xem lại và gỡ",
        intro: "", empty: "CleanMac không thể gỡ ứng dụng này.",
      }} />
  );
  return (
    <Page title="Ứng dụng" subtitle="Ứng dụng đã cài và dung lượng"
      action={<label className="pill"><Search size={14} /><input className="w-40 bg-transparent font-normal outline-none" placeholder="Tìm ứng dụng" aria-label="Tìm ứng dụng" value={query} onChange={e => setQuery(e.target.value)} /></label>}>
      <Loaded load={load}>{apps => {
        const shown = apps.filter(a => a.name.toLowerCase().includes(query.trim().toLowerCase()));
        return shown.length === 0 ? <Notice>Không tìm thấy ứng dụng.</Notice> : (
          <div className="card solid overflow-hidden">{shown.map(a => (
            <div className="row" key={a.path}><AppWindow size={20} color="var(--accent)" />
              <span className="min-w-0 flex-1"><span className="block font-medium">{a.name}</span><span className="block truncate text-xs muted">{a.bundle_id}</span></span>
              <span className="tag muted">{a.source}</span><span className="w-20 text-right font-semibold">{a.size}</span>
              <button className="icon" title="Hiện trong Finder" aria-label={`Hiện ${a.name} trong Finder`} onClick={() => void reveal(a.path)}><FolderSearch size={16} /></button>
              <button className="pill" onClick={() => setTarget(a)}>Gỡ…</button></div>
          ))}</div>
        );
      }}</Loaded>
    </Page>
  );
}

const commands: Record<string, string> = { clean: "Dọn dẹp", uninstall: "Gỡ ứng dụng", purge: "Dọn dự án", optimize: "Tối ưu", installer: "Bộ cài", slim: "Giảm dung lượng app", analyze: "Phân tích ổ đĩa" };
const commandName = (raw: string) => {
  const dry = raw.endsWith("-dry-run");
  const base = dry ? raw.slice(0, -"-dry-run".length) : raw;
  return `${commands[base] ?? base}${dry ? " (xem trước)" : ""}`;
};

export const History = () => (
  <Page title="Lịch sử" subtitle="Dùng chung nhật ký với Mole CLI">
    <Loaded load={getHistory}>{({ sessions }) => sessions.length === 0 ? <Notice>Chưa có hoạt động nào.</Notice> : (
      <div className="card solid overflow-hidden">{sessions.map(s => (
        <div className="row" key={`${s.run_id}-${s.started_at}`}>
          <span className="flex-1"><span className="block font-medium">{commandName(s.command)}</span><span className="text-xs muted">{s.started_at}{!s.ended_at && " · chưa kết thúc"}</span></span>
          {s.actions.failed > 0 && <span className="tag" style={{ color: "var(--danger)" }}>{s.actions.failed} lỗi</span>}
          <span className="muted">{s.items} mục · {s.actions.skipped} bỏ qua</span><span className="w-20 text-right font-semibold">{s.size}</span>
        </div>
      ))}</div>
    )}</Loaded>
  </Page>
);

export function Settings() {
  const granted = useDiskAccess();
  return (
    <Page title="Cài đặt" subtitle={`CleanMac ${version} · GPL-3.0`}>
      <div className="card solid overflow-hidden">
        <div className="row"><span className="flex-1"><b className="block">Truy cập toàn bộ ổ đĩa</b><span className="muted">
          {granted === undefined ? "Chưa kiểm tra được" : granted ? "Đã bật" : "Chưa bật. Thùng rác và dữ liệu của nhiều ứng dụng sẽ bị bỏ qua khi quét."}</span></span>
          <button className="pill" onClick={() => void openPage("full-disk-access")}>Mở Cài đặt</button></div>
        <div className="row"><span className="flex-1"><b className="block">Phiên bản mới</b><span className="muted">Xem các bản phát hành trên GitHub</span></span>
          <button className="pill" onClick={() => void openPage("releases")}>Mở trang</button></div>
        <div className="row"><span className="flex-1"><b className="block">Giao diện</b><span className="muted">Theo thiết lập sáng, tối và độ trong suốt của macOS</span></span></div>
        <div className="row"><span className="flex-1"><b className="block">Engine</b><span className="muted">Dùng Mole CLI mã nguồn mở. CleanMac không phải sản phẩm chính thức của Mole.</span></span></div>
        <div className="row"><span className="flex-1"><b className="block">Quyền riêng tư</b><span className="muted">CleanMac không gửi dữ liệu sử dụng.</span></span></div>
      </div>
    </Page>
  );
}
