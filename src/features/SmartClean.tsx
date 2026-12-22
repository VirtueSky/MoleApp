import { useRef, useState } from "react";
import { LockKeyhole, Sparkles, TriangleAlert } from "lucide-react";
import { Notice, Page } from "../components/ui";
import { isDemo, scanClean } from "../services/engine";
import { defaultSelection, formatBytes, summarize } from "../services/format";
import type { Risk, ScanPlan } from "../services/types";

const risks: Record<Risk, { label: string; color: string }> = {
  low: { label: "Rủi ro thấp", color: "var(--muted)" },
  medium: { label: "Nên xem lại", color: "var(--warn)" },
  high: { label: "Rủi ro cao", color: "var(--danger)" },
};

export function SmartClean() {
  const [plan, setPlan] = useState<ScanPlan>();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const dialog = useRef<HTMLDialogElement>(null);

  async function scan() {
    setBusy(true); setError(undefined);
    try { const next = await scanClean(); setPlan(next); setSelected(defaultSelection(next.items)); }
    catch (e) { setPlan(undefined); setError(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  }
  function toggle(id: string) {
    setSelected(old => { const next = new Set(old); if (!next.delete(id)) next.add(id); return next; });
  }

  const items = plan?.items ?? [];
  const total = summarize(items, selected);
  const size = `${total.hasUnknownSize ? "ít nhất " : ""}${formatBytes(total.bytes)}`;
  return (
    <Page title="Dọn thông minh" subtitle="Xem và chọn từng mục trước khi xóa"
      action={<button className="pill" disabled={busy} onClick={scan}><Sparkles size={15} />{busy ? "Đang quét…" : plan ? "Quét lại" : "Bắt đầu quét"}</button>}>
      {error ? <Notice>{error}</Notice> : !plan ? <Notice>Quét chỉ đọc dữ liệu, không xóa bất cứ thứ gì.</Notice> : <>
        <div className="space-y-4 pb-20">
          {[...new Set(items.map(i => i.category))].map(category => (
            <div key={category}><h2 className="mb-2 px-1 font-semibold">{category}</h2>
              <div className="card solid overflow-hidden">
                {items.filter(i => i.category === category).map(i => (
                  <label className="row" key={i.id}>
                    <input type="checkbox" checked={selected.has(i.id)} disabled={i.requiresElevation} onChange={() => toggle(i.id)} />
                    <span className="min-w-0 flex-1"><span className="block font-medium">{i.label}</span>
                      <span className="block truncate text-xs muted" title={i.displayPath}>{i.displayPath}</span></span>
                    {i.requiresElevation
                      ? <span className="flex items-center gap-1 text-xs muted"><LockKeyhole size={13} />Cần quyền admin, chưa hỗ trợ</span>
                      : <span className="tag" style={{ color: risks[i.risk].color }}>{risks[i.risk].label}</span>}
                    <span className="w-20 text-right font-semibold tabular-nums">{formatBytes(i.bytes)}</span>
                  </label>
                ))}
              </div></div>
          ))}
        </div>
        <div className="card solid fixed right-7 bottom-6 flex items-center gap-5 py-3 pr-3 pl-5" style={{ borderRadius: 999 }}>
          <span>Đã chọn {total.count} mục · <b>{size}</b></span>
          <button className="pill primary" disabled={!total.count} onClick={() => dialog.current?.showModal()}>Xem lại và dọn</button>
        </div>
        <dialog ref={dialog} className="card solid" aria-labelledby="confirm-title">
          <TriangleAlert size={30} style={{ color: "var(--warn)" }} />
          <h2 id="confirm-title" className="mt-3 text-lg font-bold">Dọn {total.count} mục, {size}?</h2>
          {total.permanent > 0 && <p className="mt-2">{total.permanent} mục sẽ bị <b>xóa vĩnh viễn</b> và không thể khôi phục từ Thùng rác.</p>}
          {isDemo && <p className="mt-2 muted">Đây là bản xem thử, chưa có gì bị xóa.</p>}
          <div className="mt-6 flex justify-end gap-3">
            <button className="pill" autoFocus onClick={() => dialog.current?.close()}>Hủy</button>
            <button className="pill danger" disabled>Xóa vĩnh viễn</button>
          </div>
        </dialog>
      </>}
    </Page>
  );
}
