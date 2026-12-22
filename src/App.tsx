import { useState } from "react";
import { AppWindow, ChartPie, Code, History as HistoryIcon, LayoutDashboard, Settings as SettingsIcon, Sparkles, Zap } from "lucide-react";
import { Apps, Disk, History, Planned, Settings } from "./features/Lists";
import { Overview } from "./features/Overview";
import { SmartClean } from "./features/SmartClean";
import { isDemo } from "./services/engine";

const pages = [
  { id: "overview", label: "Tổng quan", icon: LayoutDashboard },
  { id: "clean", label: "Dọn thông minh", icon: Sparkles },
  { id: "disk", label: "Phân tích ổ đĩa", icon: ChartPie },
  { id: "apps", label: "Ứng dụng", icon: AppWindow },
  { id: "optimize", label: "Tối ưu", icon: Zap },
  { id: "developer", label: "Nhà phát triển", icon: Code },
  { id: "history", label: "Lịch sử", icon: HistoryIcon },
  { id: "settings", label: "Cài đặt", icon: SettingsIcon },
] as const;
type PageId = (typeof pages)[number]["id"];

export function App() {
  const [page, setPage] = useState<PageId>(() => pages.find(p => p.id === location.hash.slice(1))?.id ?? "overview");
  return (
    <div className={`flex h-full ${isDemo ? "demo" : ""}`}>
      <aside className="sidebar flex w-56 shrink-0 flex-col px-3 pb-4">
        {/* Room for the native traffic lights. */}
        <div data-tauri-drag-region className="h-14 shrink-0" />
        <nav aria-label="Điều hướng chính" className="space-y-1">
          {pages.map(({ id, label, icon: Icon }) => (
            <button key={id} className="nav" aria-current={page === id ? "page" : undefined} onClick={() => setPage(id)}><Icon size={17} />{label}</button>
          ))}
        </nav>
        {isDemo && <p className="mt-auto px-2 text-xs muted">Bản xem thử, dữ liệu mẫu</p>}
      </aside>
      <main className="min-w-0 flex-1">
        {page === "overview" && <Overview onClean={() => setPage("clean")} />}
        {page === "clean" && <SmartClean />}
        {page === "disk" && <Disk />}
        {page === "apps" && <Apps />}
        {page === "optimize" && <Planned title="Tối ưu" detail="Bạn sẽ chọn được từng tác vụ bảo trì trước khi chạy." />}
        {page === "developer" && <Planned title="Nhà phát triển" detail="Dọn artifact dự án, bộ cài cũ và mã Intel dư thừa." />}
        {page === "history" && <History />}
        {page === "settings" && <Settings />}
      </main>
    </div>
  );
}
