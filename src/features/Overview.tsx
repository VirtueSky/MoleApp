import { useEffect, useState } from "react";
import { ArrowDown, ArrowUp, Cpu, HardDrive, MemoryStick, Network, Sparkles } from "lucide-react";
import { Meter, Notice, Page } from "../components/ui";
import { watchStatus } from "../services/engine";
import { formatBytes } from "../services/format";
import type { StatusSnapshot } from "../services/types";

export function Overview({ onClean }: { onClean: () => void }) {
  const [status, setStatus] = useState<StatusSnapshot>();
  const [error, setError] = useState<string>();
  useEffect(() => {
    let stop: (() => void) | undefined;
    const sync = () => {
      stop?.();
      stop = document.hidden ? undefined : watchStatus(setStatus, setError);
    };
    sync();
    document.addEventListener("visibilitychange", sync);
    return () => { document.removeEventListener("visibilitychange", sync); stop?.(); };
  }, []);

  const disk = status?.disks?.find(d => !d.external) ?? status?.disks?.[0];
  const rx = status?.network?.reduce((n, i) => n + i.rx_rate_mbs, 0) ?? 0;
  const tx = status?.network?.reduce((n, i) => n + i.tx_rate_mbs, 0) ?? 0;
  return (
    <Page title="Tổng quan" subtitle={status ? `${status.hardware.model} · ${status.hardware.cpu_model} · ${status.hardware.os_version}` : "Đang đọc trạng thái máy"}
      action={<button className="pill primary" onClick={onClean}><Sparkles size={15} />Quét máy</button>}>
      {error ? <Notice>Không đọc được trạng thái máy. {error}</Notice> : !status ? <Notice>Đang tải…</Notice> : (
        <div className="grid grid-cols-6 gap-4">
          <div className="card col-span-2 flex items-center gap-5 p-5">
            <svg viewBox="0 0 80 80" className="size-24 shrink-0" role="img" aria-label={`Điểm sức khỏe ${status.health_score} trên 100`}>
              <circle cx="40" cy="40" r="34" fill="none" stroke="var(--line)" strokeWidth="7" />
              <circle cx="40" cy="40" r="34" fill="none" stroke="#24b59c" strokeWidth="7" strokeLinecap="round" pathLength="100"
                strokeDasharray={`${status.health_score} 100`} transform="rotate(-90 40 40)" />
              <text x="40" y="47" textAnchor="middle" fontSize="21" fontWeight="700" fill="currentColor">{status.health_score}</text>
            </svg>
            <div><h2 className="font-semibold">Sức khỏe</h2><p className="muted">{status.health_score_msg}</p></div>
          </div>
          <div className="card col-span-4 p-5">
            <h2 className="mb-3 flex items-center gap-2 font-semibold"><HardDrive size={16} />Ổ đĩa</h2>
            {disk ? <>
              <p className="mb-3 text-2xl font-bold">{formatBytes(disk.total - disk.used)} <span className="text-sm font-normal muted">còn trống trong {formatBytes(disk.total)}</span></p>
              <Meter value={disk.used_percent} label="Dung lượng đã dùng" />
              <p className="mt-2 muted">Đã dùng {Math.round(disk.used_percent)}% · Thùng rác {formatBytes(status.trash_size)}</p>
            </> : <p className="muted">Không có dữ liệu ổ đĩa</p>}
          </div>
          <div className="card col-span-2 p-5">
            <h2 className="flex items-center gap-2 font-semibold"><Cpu size={16} />CPU</h2>
            <p className="my-2 text-2xl font-bold">{Math.round(status.cpu.usage)}%</p>
            <Meter value={status.cpu.usage} label="CPU" /><p className="mt-2 muted">{status.cpu.core_count} nhân</p>
          </div>
          <div className="card col-span-2 p-5">
            <h2 className="flex items-center gap-2 font-semibold"><MemoryStick size={16} />Bộ nhớ</h2>
            <p className="my-2 text-2xl font-bold">{Math.round(status.memory.used_percent)}%</p>
            <Meter value={status.memory.used_percent} label="Bộ nhớ" />
            <p className="mt-2 muted">{formatBytes(status.memory.used)} / {formatBytes(status.memory.total)}</p>
          </div>
          <div className="card col-span-2 p-5">
            <h2 className="mb-3 flex items-center gap-2 font-semibold"><Network size={16} />Mạng</h2>
            <p className="flex items-center gap-2 text-lg font-semibold"><ArrowDown size={16} />{rx.toFixed(1)} MB/s</p>
            <p className="flex items-center gap-2 text-lg font-semibold"><ArrowUp size={16} />{tx.toFixed(1)} MB/s</p>
          </div>
          <div className="card solid col-span-6 overflow-hidden">
            <h2 className="px-4 pt-4 pb-2 font-semibold">Ứng dụng dùng nhiều tài nguyên</h2>
            {(status.top_processes ?? []).slice(0, 5).map(p => (
              <div className="row" key={p.pid}><span className="flex-1">{p.name}</span>
                <span className="w-20 text-right tabular-nums">{p.cpu.toFixed(1)}%</span>
                <span className="w-24 text-right tabular-nums muted">{formatBytes(p.memory_bytes ?? null)}</span></div>
            ))}
          </div>
        </div>
      )}
    </Page>
  );
}
