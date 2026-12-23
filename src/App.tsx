import { useEffect, useState, type ReactNode } from "react";
import { AppWindow, ArrowDownToLine, ChartPie, Code, History as HistoryIcon, LayoutDashboard, Settings as SettingsIcon, Sparkles, Zap } from "lucide-react";
import { Apps, Disk, History, Settings } from "./features/Lists";
import { Developer, Optimize, SmartClean } from "./features/Modules";
import { asDetail, Overview, type Detail } from "./features/Overview";
import { useUpdate } from "./features/Update";
import { isDemo, onOpenPage } from "./services/engine";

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

/** These stay mounted after the first visit, so a scan or removal in progress is never lost. */
const kept: Partial<Record<PageId, ReactNode>> = {
  clean: <SmartClean />, disk: <Disk />, apps: <Apps />, optimize: <Optimize />, developer: <Developer />,
};

export function App() {
  const [page, setPage] = useState<PageId>(() => pages.find(p => p.id === location.hash.slice(1))?.id ?? "overview");
  const [visited, setVisited] = useState<ReadonlySet<string>>(() => new Set([page]));
  // Lives here so that choosing "Tổng quan" in the sidebar also leaves a detail screen.
  const [detail, setDetail] = useState<Detail>();
  const update = useUpdate();
  const go = (id: PageId) => { setPage(id); setDetail(undefined); setVisited(old => new Set(old).add(id)); };
  useEffect(() => onOpenPage(name => {
    const wanted = asDetail(name);
    if (wanted) { go("overview"); setDetail(wanted); }
    else if (name === "clean") go("clean");
  }), []);
  return (
    <div className={`flex h-full ${isDemo ? "demo" : ""}`}>
      <aside className="sidebar flex w-56 shrink-0 flex-col px-3 pb-4">
        {/* Room for the native traffic lights. */}
        <div data-tauri-drag-region className="h-14 shrink-0" />
        <nav aria-label="Điều hướng chính" className="space-y-1">
          {pages.map(({ id, label, icon: Icon }) => (
            <button key={id} className="nav" aria-current={page === id ? "page" : undefined} onClick={() => go(id)}><Icon size={17} />{label}</button>
          ))}
        </nav>
        <div className="mt-auto" />
        {(update.state.name === "available" || update.state.name === "installing") && (
          <button className="pill mb-2" onClick={() => go("settings")}><ArrowDownToLine size={15} />Có bản {update.state.version}</button>
        )}
        {isDemo && <p className="px-2 text-xs muted">Bản xem thử, dữ liệu mẫu</p>}
      </aside>
      <main className="min-w-0 flex-1">
        {page === "overview" && <Overview detail={detail} onDetail={setDetail} onClean={() => go("clean")} onAnalyze={() => go("disk")} />}
        {page === "history" && <History />}
        {page === "settings" && <Settings update={update} />}
        {Object.entries(kept).map(([id, content]) => visited.has(id) && <div key={id} className="h-full" hidden={page !== id}>{content}</div>)}
      </main>
    </div>
  );
}
