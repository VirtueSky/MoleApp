import { useEffect, useRef, useState } from "react";
import cleanArt from "../assets/clean.webp";
import developerArt from "../assets/developer.webp";
import optimizeArt from "../assets/optimize.webp";
import { Art, Page, Notice, Loaded } from "../components/ui";
import { errorText, hasFullDiskAccess, isDemo, optimize, optimizeTasks, cancelJob } from "../services/engine";
import type { OptimizeResult, OptimizeTask, Outcome } from "../services/types";
import { AccessNotice, PlanFlow } from "./PlanFlow";

export function useDiskAccess() {
  const [granted, setGranted] = useState<boolean>();
  useEffect(() => {
    const check = () => void hasFullDiskAccess().then(setGranted, () => setGranted(undefined));
    check();
    window.addEventListener("focus", check);
    return () => window.removeEventListener("focus", check);
  }, []);
  return granted;
}

export function SmartClean() {
  const granted = useDiskAccess();
  return <PlanFlow module="clean" header={<AccessNotice granted={granted} />} text={{
    art: cleanArt, title: "Dọn thông minh", subtitle: "Xem và chọn từng mục trước khi xóa", scanLabel: "Bắt đầu quét", applyLabel: "Xem lại và dọn",
    intro: "Quét chỉ đọc dữ liệu, không xóa bất cứ thứ gì.", empty: "Máy đã sạch, không có gì để dọn.",
  }} />;
}

export function Developer() {
  const [tab, setTab] = useState<"purge" | "installer">("purge");
  const tabs = (
    <div role="tablist" className="mb-4 flex gap-2">
      {([["purge", "Dự án"], ["installer", "Bộ cài"]] as const).map(([id, label]) => (
        <button key={id} role="tab" aria-selected={tab === id} className={`pill ${tab === id ? "primary" : ""}`} onClick={() => setTab(id)}>{label}</button>
      ))}
    </div>
  );
  // Both stay mounted, so switching tabs loses no scan.
  return <>
    <div className="h-full" hidden={tab !== "purge"}><PlanFlow module="purge" header={tabs} text={{
      art: developerArt, title: "Nhà phát triển", subtitle: "Dọn file build của các dự án lâu không dùng", scanLabel: "Quét dự án", applyLabel: "Xem lại và dọn",
      intro: "Tìm node_modules, target, build và các thư mục tạo lại được trong những dự án không thay đổi gần đây.", empty: "Không có file build cũ nào.",
    }} /></div>
    <div className="h-full" hidden={tab !== "installer"}><PlanFlow module="installer" header={tabs} text={{
      art: developerArt, title: "Nhà phát triển", subtitle: "Dọn các bộ cài đã tải về", scanLabel: "Tìm bộ cài", applyLabel: "Xem lại và xóa",
      intro: "Tìm file .dmg, .pkg, .iso, .xip và .zip chứa bộ cài trong Downloads, Desktop và các thư mục tải về.", empty: "Không có bộ cài nào.",
    }} /></div>
  </>;
}

const taskText: Record<string, [name: string, description: string]> = {
  cache_refresh: ["Làm mới bộ nhớ đệm Finder", "Tạo lại ảnh xem trước và biểu tượng file"],
  saved_state_cleanup: ["Xóa trạng thái cửa sổ cũ", "Trạng thái đã lưu của ứng dụng quá 30 ngày"],
  fix_broken_configs: ["Sửa file cấu hình hỏng", "File tùy chọn không còn đọc được"],
  network_optimization: ["Làm mới DNS", "Xóa bộ nhớ đệm DNS"],
  sqlite_vacuum: ["Nén cơ sở dữ liệu", "Mail, Safari và Tin nhắn; bỏ qua nếu ứng dụng đang mở"],
  prevent_network_dsstore: ["Ngừng tạo .DS_Store trên ổ mạng và USB", "Đổi lâu dài một thiết lập của Finder"],
  legacy_overrides_audit: ["Gỡ thiết lập ẩn cũ", "App Nap và kiểm tra ảnh đĩa bị công cụ khác tắt"],
  network_stack_optimize: ["Làm mới ngăn xếp mạng", "Xóa bảng định tuyến và ARP"],
  disk_permissions_repair: ["Sửa quyền thư mục", "Đặt lại quyền của thư mục người dùng"],
  spotlight_index_optimize: ["Tạo lại chỉ mục Spotlight", "Chỉ khi tìm kiếm chậm"],
  spotlight_orphan_rules_cleanup: ["Dọn quy tắc Spotlight", "Quy tắc của ứng dụng đã gỡ"],
  periodic_maintenance: ["Bảo trì định kỳ", "Chạy script bảo trì của macOS nếu đã lâu"],
  shared_file_list_repair: ["Sửa danh sách Finder", "Mục yêu thích và tài liệu gần đây bị hỏng"],
  disk_verify: ["Kiểm tra ổ đĩa", "Chỉ kiểm tra, không sửa"],
  login_items_audit: ["Kiểm tra mục đăng nhập", "Tìm mục bị hỏng. macOS có thể hỏi quyền điều khiển System Events"],
  quarantine_cleanup: ["Xóa lịch sử tải về của Gatekeeper", "Danh sách nguồn các file đã tải"],
  launch_agents_cleanup: ["Kiểm tra tác vụ nền", "Liệt kê LaunchAgent trỏ tới file không còn tồn tại"],
  notification_cleanup: ["Dọn thông báo cũ", "Thông báo đã hiển thị"],
  coreduet_cleanup: ["Dọn dữ liệu sử dụng cũ", "Dữ liệu theo dõi thói quen dùng ứng dụng"],
};
const outcomes: Record<Outcome, [label: string, color: string]> = {
  applied: ["Đã thực hiện", "var(--ok)"], unchanged: ["Không cần làm gì", "var(--muted)"], skipped: ["Bỏ qua", "var(--muted)"],
  unavailable: ["Máy không hỗ trợ", "var(--muted)"], attention: ["Cần bạn xem", "var(--warn)"], failed: ["Lỗi", "var(--danger)"],
};

export const Optimize = () => (
  <Loaded load={optimizeTasks} wrap={body => <Page title="Tối ưu" subtitle="Chọn từng tác vụ bảo trì">{body}</Page>}>
    {tasks => <OptimizeTasks tasks={tasks} />}
  </Loaded>
);

function OptimizeTasks({ tasks }: { tasks: OptimizeTask[] }) {
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [results, setResults] = useState<OptimizeResult["results"]>([]);
  const [running, setRunning] = useState(false);
  const [message, setMessage] = useState<string>();
  const dialog = useRef<HTMLDialogElement>(null);
  const toggle = (id: string) => setSelected(old => { const next = new Set(old); if (!next.delete(id)) next.add(id); return next; });
  async function run() {
    dialog.current?.close();
    setRunning(true); setMessage(undefined); setResults([]);
    const chosen = tasks.filter(t => selected.has(t.id)).map(t => t.id);
    try {
      const outcome = await optimize(chosen, () => {});
      setResults(outcome.results);
      if (outcome.cancelled) setMessage("Đã dừng. Các tác vụ sau đó chưa chạy.");
      else if (outcome.results.length < chosen.length) setMessage("Engine dừng sớm, một số tác vụ chưa chạy.");
    } catch (e) { setMessage(errorText(e)); }
    finally { setRunning(false); setSelected(new Set()); }
  }
  return (
    <Page title="Tối ưu" subtitle="Chọn từng tác vụ bảo trì"
      action={running
        ? <button className="pill" onClick={() => void cancelJob()}>Dừng</button>
        : <button className="pill primary" disabled={selected.size === 0} onClick={() => dialog.current?.showModal()}>Chạy {selected.size || ""} tác vụ</button>}>
      {running && <p role="status" className="mb-3 flex items-center gap-3"><span className="spinner small" aria-hidden />Đang chạy, có thể mất vài phút…</p>}
      {message && <p role="status" className="mb-3" style={{ color: "var(--warn)" }}>{message}</p>}
      {tasks.length === 0 ? <Notice>Engine không có tác vụ nào.</Notice> : (
        <div className="card solid overflow-hidden">{tasks.map(task => {
          const [name, description] = taskText[task.id] ?? [task.name, task.description];
          const result = results.find(r => r.id === task.id);
          return (
            <label className="row" key={task.id}>
              <input type="checkbox" checked={selected.has(task.id)} disabled={task.needsAdmin || running} onChange={() => toggle(task.id)} />
              <span className="min-w-0 flex-1"><span className="block font-medium">{name}</span><span className="block text-xs muted">{description}</span>
                {result?.detail && <span className="mt-1 block text-xs whitespace-pre-wrap muted select-text">{result.detail}</span>}</span>
              {result ? <span className="tag" style={{ color: outcomes[result.outcome][1] }}>{outcomes[result.outcome][0]}</span>
                : task.needsAdmin && <span className="text-xs muted">Cần quyền admin, chưa hỗ trợ</span>}
            </label>
          );
        })}</div>
      )}
      <dialog ref={dialog} className="card solid" aria-labelledby="confirm-optimize">
        <Art src={optimizeArt} size={96} />
        <h2 id="confirm-optimize" className="mt-3 text-lg font-bold">Chạy {selected.size} tác vụ bảo trì?</h2>
        <p className="mt-2">Các tác vụ này thay đổi thiết lập hoặc dữ liệu tạm của macOS và không có nút hoàn tác.</p>
        {isDemo && <p className="mt-2 muted">Đây là bản xem thử, không có gì thay đổi.</p>}
        <div className="mt-6 flex justify-end gap-3">
          <button className="pill" autoFocus onClick={() => dialog.current?.close()}>Hủy</button>
          <button className="pill primary" onClick={() => void run()}>Chạy</button>
        </div>
      </dialog>
    </Page>
  );
}
