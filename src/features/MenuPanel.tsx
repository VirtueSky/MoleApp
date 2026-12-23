import { useEffect, useState, type ReactNode } from "react";
import { AppWindow, ArrowDown, ArrowUp, BatteryMedium, ChevronRight, Cpu, HardDrive, MemoryStick, Network, Power, Sparkles, type LucideIcon } from "lucide-react";
import { Meter } from "../components/ui";
import { applyAppearance, loadAppearance } from "../services/appearance";
import { closePanel, errorText, openMain, quitApp, watchVisible } from "../services/engine";
import { batteryState, formatBytes, formatMemory, mainBattery, mainDisk, networkRates } from "../services/format";
import { useStatus } from "./useStatus";

function Tile({ icon: Icon, title, value, note, percent, wide, onOpen, children }: {
  icon: LucideIcon; title: string; value?: string; note?: string; percent?: number; wide?: boolean; onOpen?: () => void; children?: ReactNode;
}) {
  const heading = <><Icon size={14} /><span className="flex-1">{title}</span></>;
  return (
    <div className={`card flex flex-col justify-between p-3 ${onOpen ? "link" : ""} ${wide ? "col-span-2" : ""}`}>
      <h2 className="font-semibold">{onOpen
        ? <button aria-label={`${title}, xem chi tiết`} onClick={onOpen}>{heading}<ChevronRight size={14} className="muted" /></button>
        : <span className="flex items-center gap-2">{heading}</span>}</h2>
      {children ?? <>
        <p className="truncate text-xs muted"><span className="text-lg font-bold tabular-nums" style={{ color: "var(--text)" }}>{value ?? "…"}</span> {note}</p>
        <Meter value={percent ?? 0} label={title} />
      </>}
    </div>
  );
}

/** The menu bar panel. Its size is fixed in src-tauri/src/menu.rs. */
export function MenuPanel() {
  const { status, error } = useStatus();
  const [problem, setProblem] = useState<string>();
  useEffect(() => watchVisible(visible => {
    // The main window may have changed the theme since the panel was last open.
    if (visible) { setProblem(undefined); applyAppearance(loadAppearance()); }
  }), []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") void closePanel(); };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, []);
  const run = (action: Promise<void>) => { action.catch(e => setProblem(errorText(e))); };
  const open = (page?: string) => run(openMain(page));

  const disk = mainDisk(status?.disks ?? null);
  const battery = mainBattery(status?.batteries ?? null);
  const { rx, tx } = networkRates(status?.network ?? null);
  const message = problem ?? (error && `Không đọc được trạng thái máy. ${error}`);
  return (
    <div className="panel flex h-full flex-col gap-2.5 p-3">
      <header className="flex items-baseline gap-2 px-1">
        <h1 className="text-base font-bold">CleanMac</h1>
        <p role="status" className="min-w-0 flex-1 truncate text-right text-xs muted" title={message}
          style={message ? { color: "var(--warn)" } : undefined}>
          {message ?? (status ? `Sức khỏe ${status.health_score}/100` : "Đang đọc trạng thái máy")}</p>
      </header>
      <div className="grid min-h-0 flex-1 grid-cols-2 grid-rows-3 gap-2.5">
        <Tile wide icon={HardDrive} title="Ổ đĩa" onOpen={() => open("disk")} percent={disk?.used_percent}
          value={disk && formatBytes(disk.total - disk.used)} note={disk && `còn trống trong ${formatBytes(disk.total)}`} />
        <Tile icon={Cpu} title="CPU" onOpen={() => open("cpu")} percent={status?.cpu.usage}
          value={status && `${Math.round(status.cpu.usage)}%`} note={status && `${status.cpu.core_count} nhân`} />
        <Tile icon={MemoryStick} title="Bộ nhớ" onOpen={() => open("memory")} percent={status?.memory.used_percent}
          value={status && `${Math.round(status.memory.used_percent)}%`} note={status && formatMemory(status.memory.used)} />
        {battery && <Tile icon={BatteryMedium} title="Pin" onOpen={() => open("battery")} percent={battery.percent}
          value={`${Math.round(battery.percent)}%`} note={batteryState(battery.status)} />}
        <Tile wide={!battery} icon={Network} title="Mạng">
          <div className="space-y-1 font-semibold tabular-nums">
            <p className="flex items-center gap-2"><ArrowDown size={14} aria-label="Tải xuống" />{rx.toFixed(1)} MB/s</p>
            <p className="flex items-center gap-2"><ArrowUp size={14} aria-label="Tải lên" />{tx.toFixed(1)} MB/s</p>
          </div>
        </Tile>
      </div>
      <button className="pill primary" onClick={() => open("clean")}><Sparkles size={15} />Quét máy</button>
      <div className="grid grid-cols-2 gap-2.5">
        <button className="pill" onClick={() => open()}><AppWindow size={15} />Mở CleanMac</button>
        <button className="pill" onClick={() => run(quitApp())}><Power size={15} />Thoát</button>
      </div>
    </div>
  );
}
