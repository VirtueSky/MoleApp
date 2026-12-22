import { useEffect, useRef, useState, type ReactNode } from "react";
import { ChevronRight, FolderSearch, LockKeyhole, Sparkles, Square, TriangleAlert } from "lucide-react";
import doneArt from "../assets/done.webp";
import { Art, Notice, Page } from "../components/ui";
import { apply, cancelJob, errorText, isDemo, openPage, reveal, scan } from "../services/engine";
import { defaultSelection, formatBytes, groupItems, sizeText, summarize, type Group } from "../services/format";
import type { Module, Note, Progress, Report, ScanPlan } from "../services/types";

type Stage =
  | { name: "idle" }
  | { name: "scanning" | "applying"; progress?: Progress; stopping?: boolean }
  | { name: "ready"; plan: ScanPlan }
  | { name: "done"; report: Report }
  | { name: "error"; message: string };

const categories: Record<string, string> = {
  "User essentials": "Bộ nhớ đệm và nhật ký", "App caches": "Bộ nhớ đệm ứng dụng", Browsers: "Trình duyệt",
  "Cloud & Office": "Đám mây và văn phòng", "Developer tools": "Công cụ lập trình", "Apps & utilities": "Ứng dụng và tiện ích",
  Virtualization: "Máy ảo", "Application Support": "Dữ liệu tạm của ứng dụng", "App leftovers": "Phần còn sót của ứng dụng đã gỡ",
  "Apple Silicon updates": "Apple Silicon", "Device backups & firmware": "Firmware thiết bị", "Time Machine": "Time Machine",
  app: "Ứng dụng", leftover: "File tạm và nhật ký", data: "Dữ liệu của ứng dụng", system: "File hệ thống",
};
const reasons: Record<string, string> = {
  changed: "đã thay đổi sau khi quét", refused: "đang được dùng hoặc được Mole bảo vệ", timeout: "xóa quá lâu",
  not_offered: "không còn đủ điều kiện để xóa",
};
const lockedText: Partial<Record<Module, string>> = { purge: "Nằm trong thư mục đám mây", uninstall: "Cần xóa thủ công" };

function noteText({ code, text }: Note): string {
  switch (code) {
    case "homebrew": return `Ứng dụng này được cài bằng Homebrew. Hãy gỡ bằng lệnh: brew uninstall --cask ${text}`;
    case "admin": return "Gỡ ứng dụng này cần quyền admin, CleanMac chưa hỗ trợ. Bạn có thể kéo ứng dụng vào Thùng rác trong Finder.";
    case "running": return "Ứng dụng đang chạy và sẽ bị đóng khi gỡ. Hãy lưu công việc trước.";
    case "still_running": return "Ứng dụng đã được gỡ nhưng vẫn đang chạy. Hãy thoát ứng dụng đó.";
    case "system_extension": return "Phần mở rộng hệ thống có thể vẫn còn. Kiểm tra trong Cài đặt hệ thống › Mục đăng nhập & Phần mở rộng.";
    case "not_found": return "Không còn tìm thấy ứng dụng này. Hãy tải lại danh sách.";
    default: return text;
  }
}

export interface FlowText {
  art?: string; title: string; subtitle: string; intro: string; empty: string; scanLabel: string; applyLabel: string;
}

/** Scan, review, confirm, apply and report. Shared by every module that deletes. */
export function PlanFlow({ module, target, text, header, onDone }: {
  module: Module; target?: string; text: FlowText; header?: ReactNode; onDone?: () => void;
}) {
  const [stage, setStage] = useState<Stage>({ name: "idle" });
  const [selected, setSelected] = useState<ReadonlySet<number>>(new Set());
  const dialog = useRef<HTMLDialogElement>(null);
  const running = stage.name === "scanning" || stage.name === "applying";

  async function start() {
    setStage({ name: "scanning" });
    try {
      const plan = await scan(module, target, progress => setStage(s => (s.name === "scanning" ? { ...s, progress } : s)));
      setSelected(defaultSelection(plan.items));
      setStage({ name: "ready", plan });
    } catch (e) { setStage({ name: "error", message: errorText(e) }); }
  }
  async function confirm(plan: ScanPlan) {
    dialog.current?.close();
    setStage({ name: "applying" });
    try {
      const report = await apply(module, plan, [...selected], progress => setStage(s => (s.name === "applying" ? { ...s, progress } : s)));
      setStage({ name: "done", report });
      if (report.removed > 0) onDone?.();
    } catch (e) { setStage({ name: "error", message: errorText(e) }); }
  }
  function stop() {
    setStage(s => (s.name === "scanning" || s.name === "applying" ? { ...s, stopping: true } : s));
    void cancelJob();
  }
  // An app chosen for removal is scanned at once.
  const started = useRef(false);
  useEffect(() => {
    if (!target || started.current) return;
    started.current = true;
    void start();
  });

  const plan = stage.name === "ready" ? stage.plan : undefined;
  const total = summarize(plan?.items ?? [], selected);
  const appMissing = module === "uninstall" && plan !== undefined && !plan.items.some(i => i.category === "app" && selected.has(i.id));
  return (
    <Page title={text.title} subtitle={text.subtitle}
      action={!running && <button className="pill" onClick={() => void start()}><Sparkles size={15} />{stage.name === "idle" ? text.scanLabel : "Quét lại"}</button>}>
      {/* Leaving an uninstall halfway would lose its report. */}
      {!(running && module === "uninstall") && header}
      {stage.name === "idle" && <Notice art={text.art}>{text.intro}</Notice>}
      {stage.name === "error" && <Notice>{stage.message}</Notice>}
      {(stage.name === "scanning" || stage.name === "applying") && (
        <div role="status" className="card solid grid min-h-48 place-items-center gap-3 p-8 text-center">
          <span className="spinner" aria-hidden />
          <div>
            <p className="font-semibold">{stage.stopping ? "Đang dừng…" : stage.name === "scanning" ? "Đang quét…" : "Đang kiểm tra lại và xóa…"}</p>
            <p className="muted">
              {stage.progress ? `${stage.progress.count} mục${stage.name === "scanning" ? `, ${formatBytes(stage.progress.bytes)}` : ""}` : "Có thể mất vài phút"}
            </p>
            <p className="mt-1 max-w-lg truncate text-xs muted">{categories[stage.progress?.text ?? ""] ?? stage.progress?.text ?? "\u00a0"}</p>
          </div>
          <button className="pill" disabled={stage.stopping} onClick={stop}><Square size={13} />Dừng</button>
        </div>
      )}
      {stage.name === "done" && <ReportCard report={stage.report} />}
      {plan && <>
        {!plan.complete && <p className="mb-3" style={{ color: "var(--warn)" }}>Chưa quét được hết: một số vị trí không đọc được hoặc quá lâu.</p>}
        {plan.notes.map(note => <p key={note.code + note.text} className="card solid mb-3 px-4 py-3 select-text">{noteText(note)}</p>)}
        {plan.items.length === 0 ? (plan.notes.length === 0 && <Notice art={doneArt}>{text.empty}</Notice>) : (
          <div className="space-y-4 pb-20">
            {groupItems(plan.items).map(({ category, groups }) => (
              <section key={category}><h2 className="mb-2 px-1 font-semibold">{categories[category] ?? (category || "Khác")}</h2>
                <div className="card solid overflow-hidden">
                  {groups.map(group => <GroupRow key={group.key} group={group} selected={selected} onChange={setSelected} locked={lockedText[module] ?? "Cần quyền admin, chưa hỗ trợ"} />)}
                </div></section>
            ))}
          </div>
        )}
        {plan.items.length > 0 && (
          <div className="card solid fixed right-7 bottom-6 flex items-center gap-5 py-3 pr-3 pl-5" style={{ borderRadius: 999 }}>
            <span>Đã chọn {total.count} mục · <b>{sizeText(total)}</b></span>
            <button className="pill primary" disabled={!total.count || appMissing} title={appMissing ? "Hãy chọn cả ứng dụng" : undefined}
              onClick={() => dialog.current?.showModal()}>{text.applyLabel}</button>
          </div>
        )}
        <dialog ref={dialog} className="card solid" aria-labelledby={`confirm-${module}`}>
          <TriangleAlert size={30} style={{ color: "var(--warn)" }} />
          <h2 id={`confirm-${module}`} className="mt-3 text-lg font-bold">Xóa {total.count} mục, {sizeText(total)}?</h2>
          <p className="mt-2">{total.permanent > 0
            ? <>Các mục này bị <b>xóa vĩnh viễn</b> và không thể khôi phục từ Thùng rác.</>
            : "Các mục này được chuyển vào Thùng rác. Dung lượng chỉ được giải phóng khi bạn làm trống Thùng rác."}</p>
          <p className="mt-2 muted">Mục nào đã thay đổi hoặc đang được dùng sẽ được giữ lại.</p>
          {isDemo && <p className="mt-2 muted">Đây là bản xem thử, không có gì bị xóa.</p>}
          <div className="mt-6 flex justify-end gap-3">
            <button className="pill" autoFocus onClick={() => dialog.current?.close()}>Hủy</button>
            <button className="pill danger" onClick={() => void confirm(plan)}>{total.permanent > 0 ? "Xóa vĩnh viễn" : "Chuyển vào Thùng rác"}</button>
          </div>
        </dialog>
      </>}
    </Page>
  );
}

function GroupRow({ group, selected, onChange, locked }: {
  group: Group; selected: ReadonlySet<number>; onChange: (next: ReadonlySet<number>) => void; locked: string;
}) {
  const [open, setOpen] = useState(false);
  const first = group.items[0]!;
  const picked = group.items.filter(i => selected.has(i.id)).length;
  const single = group.items.length === 1;
  const total = { bytes: group.bytes, hasUnknownSize: group.items.some(i => i.bytes === null) };
  const toggle = (ids: number[], on: boolean) => {
    const next = new Set(selected);
    for (const id of ids) { if (on) next.add(id); else next.delete(id); }
    onChange(next);
  };
  return <>
    <div className="row">
      <input type="checkbox" aria-label={group.label} disabled={!first.deletable} checked={picked === group.items.length}
        ref={box => { if (box) box.indeterminate = picked > 0 && picked < group.items.length; }}
        onChange={() => toggle(group.items.map(i => i.id), picked < group.items.length)} />
      <span className="min-w-0 flex-1"><span className="block truncate font-medium">{group.label}</span>
        <span className="block truncate text-xs muted" title={single ? first.displayPath : undefined}>{single ? first.displayPath : `${group.items.length} mục`}</span></span>
      {!first.deletable ? <span className="flex items-center gap-1 text-xs muted"><LockKeyhole size={13} />{locked}</span>
        : first.risk === "medium" && <span className="tag" style={{ color: "var(--warn)" }}>Nên xem lại</span>}
      <span className="w-28 text-right font-semibold tabular-nums">{single ? formatBytes(first.bytes) : sizeText(total)}</span>
      {single
        ? <button className="icon" aria-label={`Hiện ${group.label} trong Finder`} title="Hiện trong Finder" onClick={() => void reveal(first.path)}><FolderSearch size={16} /></button>
        : <button className="icon" aria-expanded={open} aria-label={`Xem các mục của ${group.label}`} onClick={() => setOpen(!open)}>
          <ChevronRight size={16} style={{ transform: open ? "rotate(90deg)" : undefined }} /></button>}
    </div>
    {open && !single && <div className="max-h-80 overflow-y-auto">{group.items.map(i => (
      <label className="row sub" key={i.id}>
        <input type="checkbox" disabled={!i.deletable} checked={selected.has(i.id)} onChange={() => toggle([i.id], !selected.has(i.id))} />
        <span className="min-w-0 flex-1 truncate text-xs" title={i.displayPath}>{i.displayPath}</span>
        <span className="w-28 text-right text-xs tabular-nums">{formatBytes(i.bytes)}</span>
      </label>
    ))}</div>}
  </>;
}

export function ReportCard({ report }: { report: Report }) {
  const nothing = report.removed === 0;
  return (
    <div className="space-y-3">
      <div role="status" className="card solid grid place-items-center gap-2 p-8 text-center">
        {nothing ? <TriangleAlert size={34} style={{ color: "var(--warn)" }} /> : <Art src={doneArt} size={112} />}
        <h2 className="text-lg font-bold">
          {nothing ? "Không có mục nào bị xóa" : `Đã ${report.permanent ? "xóa" : "chuyển vào Thùng rác"} ${report.removed} mục, ${sizeText({ bytes: report.removedBytes, hasUnknownSize: report.hasUnknownSize })}`}
        </h2>
        {report.cancelled ? <p className="muted">Bạn đã dừng giữa chừng. Các mục còn lại được giữ nguyên.</p>
          : !report.complete && <p className="muted">Engine chưa chạy hết, một số mục có thể chưa được xử lý.</p>}
      </div>
      {report.notes.map(note => <p key={note.code + note.text} className="card solid px-4 py-3 select-text">{noteText(note)}</p>)}
      {report.kept.length > 0 && (
        <details className="card solid overflow-hidden" open={report.kept.length <= 5}>
          <summary className="px-4 py-3 font-semibold">{report.kept.length} mục được giữ lại</summary>
          {report.kept.map(k => (
            <div className="row" key={k.displayPath}><span className="min-w-0 flex-1 truncate" title={k.displayPath}>{k.displayPath}</span>
              <span className="muted">{reasons[k.reason] ?? k.reason}</span></div>
          ))}
        </details>
      )}
    </div>
  );
}

/** Without Full Disk Access the engine skips the Trash and many app folders. */
export function AccessNotice({ granted }: { granted: boolean | undefined }) {
  if (granted !== false) return null;
  return (
    <div className="card solid mb-4 flex items-center gap-4 px-4 py-3">
      <LockKeyhole size={20} style={{ color: "var(--warn)" }} />
      <p className="flex-1">Chưa có quyền <b>Truy cập toàn bộ ổ đĩa</b>, nên Thùng rác và dữ liệu của nhiều ứng dụng sẽ bị bỏ qua. Sau khi bật, hãy mở lại CleanMac.</p>
      <button className="pill" onClick={() => void openPage("full-disk-access")}>Mở Cài đặt</button>
    </div>
  );
}
