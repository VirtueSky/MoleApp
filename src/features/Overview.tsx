import { useEffect, useState, type ReactNode } from "react";
import { ArrowDown, ArrowUp, BatteryMedium, ChevronRight, Cpu, HardDrive, MemoryStick, Network, Sparkles, type LucideIcon } from "lucide-react";
import { Meter, Notice, Page } from "../components/ui";
import { watchStatus } from "../services/engine";
import { batteryState, formatBytes, mainBattery } from "../services/format";
import type { StatusSnapshot } from "../services/types";
import { BatteryDetail, CpuDetail, DiskDetail, MemoryDetail, ProcessRows } from "./Details";

export type Detail = "cpu" | "memory" | "disk" | "battery";

function LinkCard({ icon: Icon, title, className, onOpen, children }: {
  icon: LucideIcon; title: string; className: string; onOpen: () => void; children: ReactNode;
}) {
  return (
    <div className={`card link p-5 ${className}`}>
      <h2 className="font-semibold"><button aria-label={`${title}, xem chi tiết`} onClick={onOpen}>
        <Icon size={16} /><span className="flex-1">{title}</span><ChevronRight size={16} className="muted" />
      </button></h2>
      {children}
    </div>
  );
}

export function Overview({ detail, onDetail, onClean, onAnalyze }: {
  detail: Detail | undefined; onDetail: (detail: Detail | undefined) => void; onClean: () => void; onAnalyze: () => void;
}) {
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
  const battery = mainBattery(status?.batteries ?? null);

  if (status && !error && detail) {
    const props = { status, onBack: () => onDetail(undefined) };
    if (detail === "cpu") return <CpuDetail {...props} />;
    if (detail === "memory") return <MemoryDetail {...props} />;
    if (detail === "disk") return <DiskDetail {...props} onAnalyze={onAnalyze} />;
    return <BatteryDetail {...props} />;
  }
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
          <LinkCard icon={HardDrive} title="Ổ đĩa" className="col-span-4" onOpen={() => onDetail("disk")}>
            {disk ? <>
              <p className="my-3 text-2xl font-bold">{formatBytes(disk.total - disk.used)} <span className="text-sm font-normal muted">còn trống trong {formatBytes(disk.total)}</span></p>
              <Meter value={disk.used_percent} label="Dung lượng đã dùng" />
              <p className="mt-2 muted">Đã dùng {Math.round(disk.used_percent)}% · Thùng rác {formatBytes(status.trash_size)}</p>
            </> : <p className="mt-3 muted">Không có dữ liệu ổ đĩa</p>}
          </LinkCard>
          <LinkCard icon={Cpu} title="CPU" className="col-span-2" onOpen={() => onDetail("cpu")}>
            <p className="my-2 text-2xl font-bold">{Math.round(status.cpu.usage)}%</p>
            <Meter value={status.cpu.usage} label="CPU" /><p className="mt-2 muted">{status.cpu.core_count} nhân</p>
          </LinkCard>
          <LinkCard icon={MemoryStick} title="Bộ nhớ" className="col-span-2" onOpen={() => onDetail("memory")}>
            <p className="my-2 text-2xl font-bold">{Math.round(status.memory.used_percent)}%</p>
            <Meter value={status.memory.used_percent} label="Bộ nhớ" />
            <p className="mt-2 muted">{formatBytes(status.memory.used)} / {formatBytes(status.memory.total)}</p>
          </LinkCard>
          {battery && (
            <LinkCard icon={BatteryMedium} title="Pin" className="col-span-2" onOpen={() => onDetail("battery")}>
              <p className="my-2 text-2xl font-bold">{Math.round(battery.percent)}%</p>
              <Meter value={battery.percent} label="Mức pin" /><p className="mt-2 muted">{batteryState(battery.status)}</p>
            </LinkCard>
          )}
          <div className="card col-span-2 p-5">
            <h2 className="mb-3 flex items-center gap-2 font-semibold"><Network size={16} />Mạng</h2>
            <p className="flex items-center gap-2 text-lg font-semibold"><ArrowDown size={16} />{rx.toFixed(1)} MB/s</p>
            <p className="flex items-center gap-2 text-lg font-semibold"><ArrowUp size={16} />{tx.toFixed(1)} MB/s</p>
          </div>
          <div className={`card solid overflow-hidden ${battery ? "col-span-4" : "col-span-6"}`}>
            <h2 className="px-4 pt-4 pb-2 font-semibold">Ứng dụng dùng nhiều tài nguyên</h2>
            <ProcessRows processes={status.top_processes} />
          </div>
        </div>
      )}
    </Page>
  );
}
