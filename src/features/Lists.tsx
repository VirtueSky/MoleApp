import { useState } from "react";
import { version } from "../../package.json";
import { AppWindow, Folder, File, Search } from "lucide-react";
import { Loaded, Meter, Notice, Page } from "../components/ui";
import { analyzeHome, getHistory, listApps } from "../services/engine";
import { formatBytes } from "../services/format";

export const Disk = () => (
  <Page title="Phân tích ổ đĩa" subtitle="Những thư mục chiếm nhiều dung lượng nhất">
    <Loaded load={analyzeHome}>{result => <>
      {result.scan_status !== "complete" && <p className="mb-3" style={{ color: "var(--warn)" }}>Kết quả chưa đầy đủ: một số thư mục không đọc được.</p>}
      <div className="card solid overflow-hidden">
        {(result.entries ?? []).map(e => (
          <div className="row" key={e.path}>
            {e.is_dir ? <Folder size={18} color="var(--accent)" /> : <File size={18} />}
            <span className="w-48 truncate font-medium" title={e.path}>{e.name}</span>
            <span className="flex-1"><Meter value={result.total_size ? (e.size / result.total_size) * 100 : 0} label={e.name} /></span>
            <span className="w-20 text-right font-semibold tabular-nums">{formatBytes(e.size)}</span>
          </div>
        ))}
      </div></>}
    </Loaded>
  </Page>
);

export function Apps() {
  const [query, setQuery] = useState("");
  return (
    <Page title="Ứng dụng" subtitle="Ứng dụng đã cài và dung lượng"
      action={<label className="pill"><Search size={14} /><input className="w-40 bg-transparent font-normal outline-none" placeholder="Tìm ứng dụng" aria-label="Tìm ứng dụng" value={query} onChange={e => setQuery(e.target.value)} /></label>}>
      <Loaded load={listApps}>{apps => {
        const shown = apps.filter(a => a.name.toLowerCase().includes(query.trim().toLowerCase()));
        return shown.length === 0 ? <Notice>Không tìm thấy ứng dụng.</Notice> : (
          <div className="card solid overflow-hidden">{shown.map(a => (
            <div className="row" key={a.path}><AppWindow size={20} color="var(--accent)" />
              <span className="min-w-0 flex-1"><span className="block font-medium">{a.name}</span><span className="block truncate text-xs muted">{a.bundle_id}</span></span>
              <span className="tag muted">{a.source}</span><span className="w-20 text-right font-semibold">{a.size}</span>
              <button className="pill" disabled title="Sắp có">Gỡ</button></div>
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

export const Planned = ({ title, detail }: { title: string; detail: string }) => (
  <Page title={title} subtitle="Sắp có"><Notice>{detail}</Notice></Page>
);

export const Settings = () => (
  <Page title="Cài đặt" subtitle={`CleanMac ${version} · GPL-3.0`}>
    <div className="card solid overflow-hidden">
      <div className="row"><span className="flex-1"><b className="block">Giao diện</b><span className="muted">Theo thiết lập sáng, tối và độ trong suốt của macOS</span></span></div>
      <div className="row"><span className="flex-1"><b className="block">Engine</b><span className="muted">Dùng Mole CLI mã nguồn mở. CleanMac không phải sản phẩm chính thức của Mole.</span></span></div>
      <div className="row"><span className="flex-1"><b className="block">Quyền riêng tư</b><span className="muted">CleanMac không gửi dữ liệu sử dụng.</span></span></div>
    </div>
  </Page>
);
