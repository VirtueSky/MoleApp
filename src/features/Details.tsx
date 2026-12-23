import { useEffect, useState, type ReactNode } from "react";
import { ArrowLeft, ChartPie } from "lucide-react";
import { AppIcon, Meter, Notice, Page } from "../components/ui";
import { errorText, listProcesses, watchVisible } from "../services/engine";
import { batteryState, batteryTime, formatBytes, formatMemory, mainBattery } from "../services/format";
import type { DiskStatus, MemoryProcess, StatusSnapshot } from "../services/types";

interface DetailProps { status: StatusSnapshot; onBack: () => void }

function DetailPage({ title, subtitle, onBack, action, children }: {
  title: string; subtitle: string; onBack: () => void; action?: ReactNode; children: ReactNode;
}) {
  return (
    <Page title={title} subtitle={subtitle}
      action={<>{action}<button className="pill" autoFocus onClick={onBack}><ArrowLeft size={15} />Tổng quan</button></>}>
      <div className="space-y-4">{children}</div>
    </Page>
  );
}

function Hero({ value, note, percent, label }: { value: string; note: string; percent: number; label: string }) {
  return (
    <div className="card p-5">
      <p className="mb-3 text-3xl font-bold tabular-nums">{value} <span className="text-sm font-normal muted">{note}</span></p>
      <Meter value={percent} label={label} />
    </div>
  );
}

function Facts({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <div className="card solid overflow-hidden">
      {title && <h2 className="px-4 pt-4 pb-2 font-semibold">{title}</h2>}
      <dl>{children}</dl>
    </div>
  );
}

function Fact({ name, hint, color, children }: { name: string; hint?: string; color?: string; children: ReactNode }) {
  return (
    <div className="row">
      <dt className="flex-1">{name}{hint && <span className="block text-xs muted">{hint}</span>}</dt>
      <dd className="text-right font-semibold tabular-nums" style={{ color }}>{children}</dd>
    </div>
  );
}

export function ProcessRows({ processes }: { processes: StatusSnapshot["top_processes"] }) {
  return (processes ?? []).slice(0, 5).map(p => (
    <div className="row" key={p.pid}><span className="min-w-0 flex-1 truncate">{p.name}</span>
      <span className="w-20 text-right tabular-nums">{p.cpu.toFixed(1)}%</span>
      <span className="w-24 text-right tabular-nums muted">{formatMemory(p.memory_bytes ?? null)}</span></div>
  ));
}

export function CpuDetail({ status, onBack }: DetailProps) {
  const { cpu } = status;
  const cores = cpu.per_core_estimated ? [] : cpu.per_core ?? [];
  return (
    <DetailPage title="CPU" subtitle={status.hardware.cpu_model || "Đang đọc tên chip"} onBack={onBack}>
      <Hero value={`${Math.round(cpu.usage)}%`} note="đang sử dụng" percent={cpu.usage} label="CPU đang sử dụng" />
      <div className="card p-5">
        <h2 className="mb-3 font-semibold">Từng nhân</h2>
        {cores.length === 0 ? <p className="muted">Chưa có số liệu từng nhân</p> : (
          <div className="grid grid-cols-2 gap-x-8 gap-y-2">
            {cores.map((usage, i) => (
              <div className="flex items-center gap-3" key={i}>
                <span className="w-14 shrink-0 whitespace-nowrap muted">Nhân {i + 1}</span>
                <div className="flex-1"><Meter value={usage} label={`Nhân ${i + 1}`} /></div>
                <span className="w-10 text-right tabular-nums">{Math.round(usage)}%</span>
              </div>
            ))}
          </div>
        )}
      </div>
      <Facts>
        <Fact name="Số nhân" hint={cpu.p_core_count > 0 && cpu.e_core_count > 0
          ? `${cpu.p_core_count} nhân nhóm nhanh nhất, ${cpu.e_core_count} nhân nhóm còn lại` : undefined}>{cpu.core_count}</Fact>
        <Fact name="Tải trung bình 1 / 5 / 15 phút" hint={`Cao hơn ${cpu.core_count} trong thời gian dài nghĩa là có việc phải chờ CPU`}>
          {[cpu.load1, cpu.load5, cpu.load15].map(n => n.toFixed(2)).join(" / ")}
        </Fact>
        <Fact name="Thời gian máy đã chạy">{status.uptime.replace("d", " ngày").replace("h", " giờ").replace("m", " phút")}</Fact>
      </Facts>
      <div className="card solid overflow-hidden">
        <h2 className="px-4 pt-4 pb-2 font-semibold">Đang dùng CPU nhiều nhất</h2>
        <ProcessRows processes={status.top_processes} />
      </div>
    </DetailPage>
  );
}

const pressures: Record<string, { text: string; color: string }> = {
  normal: { text: "Bình thường", color: "var(--ok)" },
  warn: { text: "Cao", color: "var(--warn)" },
  critical: { text: "Rất cao", color: "var(--danger)" },
};

/** Reads again three seconds after each answer, while the window can be seen. */
function useProcesses() {
  const [list, setList] = useState<MemoryProcess[]>();
  const [error, setError] = useState<string>();
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let round = 0;
    const read = async (current: number) => {
      try {
        const found = await listProcesses();
        if (current === round) { setList(found); setError(undefined); }
      } catch (e) { if (current === round) setError(errorText(e)); }
      if (current === round) timer = setTimeout(() => void read(current), 3000);
    };
    const stop = () => { round++; clearTimeout(timer); };
    const unwatch = watchVisible(visible => { stop(); if (visible) void read(round); });
    return () => { unwatch(); stop(); };
  }, []);
  return { list, error };
}

function MemoryProcesses() {
  const { list, error } = useProcesses();
  return (
    <div className="card solid overflow-hidden">
      <div className="px-4 pt-4 pb-3">
        <h2 className="flex font-semibold"><span className="flex-1">Đang dùng bộ nhớ</span>
          {list && <span className="font-normal muted">{list.length} tiến trình</span>}</h2>
        <p className="text-xs muted">Một ứng dụng có thể gồm nhiều tiến trình. Số của tiến trình hệ thống là gần đúng.</p>
        {error && <p role="status" style={{ color: "var(--warn)" }}>Không cập nhật được danh sách. {error}</p>}
      </div>
      {!list ? !error && <p className="px-4 pb-4 muted">Đang tải…</p> : (
        <div className="max-h-88 overflow-y-auto" tabIndex={0} role="region" aria-label="Tiến trình đang dùng bộ nhớ" style={{ borderTop: "1px solid var(--line)" }}>
          <table className="processes">
            <thead><tr><th scope="col">Tên</th><th scope="col">PID</th><th scope="col">Bộ nhớ</th></tr></thead>
            <tbody>{list.map(p => (
              <tr key={p.pid}>
                <td><span className="flex items-center gap-3"><AppIcon path={p.app} /><span className="truncate" title={p.name}>{p.name}</span></span></td>
                <td className="muted">{p.pid}</td><td className="font-semibold">{formatMemory(p.bytes)}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export function MemoryDetail({ status, onBack }: DetailProps) {
  const { memory } = status;
  const pressure = pressures[memory.pressure];
  return (
    <DetailPage title="Bộ nhớ" subtitle={`Tổng ${formatMemory(memory.total)}`} onBack={onBack}>
      <Hero value={`${Math.round(memory.used_percent)}%`} note={`đã dùng ${formatMemory(memory.used)}`} percent={memory.used_percent} label="Bộ nhớ đã dùng" />
      <Facts>
        <Fact name="Áp lực bộ nhớ" hint="Cho biết máy có đang thiếu bộ nhớ không, chính xác hơn phần trăm đã dùng" color={pressure?.color}>
          {pressure?.text ?? "Chưa rõ"}
        </Fact>
        <Fact name="Còn dùng được">{formatMemory(memory.available)}</Fact>
        <Fact name="Bộ nhớ đệm của file" hint="macOS lấy lại được khi ứng dụng cần">{formatMemory(memory.cached || null)}</Fact>
        <Fact name="Swap đã dùng" hint="Phần dữ liệu tạm chuyển từ bộ nhớ sang ổ đĩa">
          {memory.swap_total > 0 ? `${formatMemory(memory.swap_used)} / ${formatMemory(memory.swap_total)}` : "Không dùng"}
        </Fact>
      </Facts>
      <MemoryProcesses />
    </DetailPage>
  );
}

const smart: Record<string, { text: string; color?: string }> = {
  verified: { text: "Tốt", color: "var(--ok)" },
  failing: { text: "Có dấu hiệu hỏng, hãy sao lưu ngay", color: "var(--danger)" },
  unsupported: { text: "Ổ không hỗ trợ" },
};

function DiskCard({ disk }: { disk: DiskStatus }) {
  const health = smart[disk.smart_status];
  return (
    <div className="card solid overflow-hidden">
      <div className="p-5">
        <h2 className="flex items-center gap-2 font-semibold">
          <span className="truncate">{disk.mount === "/" ? "Ổ khởi động" : disk.mount.split("/").at(-1)}</span>
          <span className="tag muted">{disk.external ? "Ổ ngoài" : "Ổ trong"}</span>
        </h2>
        <p className="my-3 text-2xl font-bold tabular-nums">{formatBytes(disk.total - disk.used)} <span className="text-sm font-normal muted">còn trống trong {formatBytes(disk.total)}</span></p>
        <Meter value={disk.used_percent} label="Dung lượng đã dùng" />
      </div>
      <dl style={{ borderTop: "1px solid var(--line)" }}>
        <Fact name="Đã dùng">{formatBytes(disk.used)} ({Math.round(disk.used_percent)}%)</Fact>
        {!!disk.purgeable && <Fact name="macOS tự giải phóng được" hint="Đã tính trong phần còn trống">{formatBytes(disk.purgeable)}</Fact>}
        <Fact name="Tình trạng SMART" color={health?.color}>{health?.text ?? "Chưa rõ"}</Fact>
        <Fact name="Định dạng">{disk.fstype.toUpperCase()}</Fact>
        <Fact name="Thiết bị" hint={disk.mount}>{disk.device}</Fact>
      </dl>
    </div>
  );
}

export function DiskDetail({ status, onBack, onAnalyze }: DetailProps & { onAnalyze: () => void }) {
  const disks = status.disks ?? [];
  return (
    <DetailPage title="Ổ đĩa" subtitle="Dung lượng, tình trạng và tốc độ" onBack={onBack}
      action={<button className="pill primary" onClick={onAnalyze}><ChartPie size={15} />Xem thư mục chiếm chỗ</button>}>
      {disks.length === 0 && <Notice>Không có dữ liệu ổ đĩa</Notice>}
      {disks.map(d => <DiskCard key={d.device} disk={d} />)}
      <Facts title="Hoạt động">
        <Fact name="Tốc độ đọc">{status.disk_io.read_rate.toFixed(1)} MB/s</Fact>
        <Fact name="Tốc độ ghi">{status.disk_io.write_rate.toFixed(1)} MB/s</Fact>
        <Fact name="Thùng rác">{formatBytes(status.trash_size)}</Fact>
      </Facts>
    </DetailPage>
  );
}

function condition(health: string): { text: string; color?: string } {
  if (!health) return { text: "Chưa rõ" };
  if (["good", "normal"].includes(health.toLowerCase())) return { text: "Bình thường", color: "var(--ok)" };
  if (/service|replace|poor|check|failure/i.test(health)) return { text: "Nên mang đi kiểm tra", color: "var(--warn)" };
  return { text: health };
}

export function BatteryDetail({ status, onBack }: DetailProps) {
  const battery = mainBattery(status.batteries);
  if (!battery) return <DetailPage title="Pin" subtitle="Không có số liệu" onBack={onBack}><Notice>Hiện không đọc được số liệu pin.</Notice></DetailPage>;
  const { battery_temp, adapter_power, battery_power } = status.thermal;
  const time = batteryTime(battery.time_left);
  const state = condition(battery.health);
  return (
    <DetailPage title="Pin" subtitle="Số liệu pin được cập nhật khoảng 30 giây một lần" onBack={onBack}>
      <Hero value={`${Math.round(battery.percent)}%`} note={batteryState(battery.status)} percent={battery.percent} label="Mức pin" />
      <Facts title="Sức khỏe pin">
        <Fact name="Tình trạng" color={state.color}>{state.text}</Fact>
        <Fact name="Dung lượng tối đa" hint="So với khi pin còn mới">{battery.capacity > 0 ? `${battery.capacity}%` : "Chưa rõ"}</Fact>
        <Fact name="Số chu kỳ sạc">{battery.cycle_count > 0 ? battery.cycle_count : "Chưa rõ"}</Fact>
        <Fact name="Nhiệt độ pin">{battery_temp > 0 ? `${battery_temp.toFixed(1)} °C` : "Chưa rõ"}</Fact>
      </Facts>
      <Facts title="Nguồn điện">
        <Fact name="Trạng thái">{batteryState(battery.status)}</Fact>
        {battery.status === "discharging" && <Fact name="Thời gian dùng còn lại">{time ?? "Chưa có ước tính"}</Fact>}
        {battery.status === "charging" && <Fact name="Thời gian đến khi sạc đầy">{time ?? "Chưa có ước tính"}</Fact>}
        {Math.abs(battery_power) >= 0.1 && <Fact name={battery_power > 0 ? "Công suất đang tiêu thụ từ pin" : "Công suất đang nạp vào pin"}>{Math.abs(battery_power).toFixed(1)} W</Fact>}
        {adapter_power > 0 && <Fact name="Công suất bộ sạc">{Math.round(adapter_power)} W</Fact>}
      </Facts>
    </DetailPage>
  );
}
