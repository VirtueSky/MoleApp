import { useEffect, useRef, useState, type ReactNode } from "react";
import { AppWindow } from "lucide-react";
import { appIcon, errorText } from "../services/engine";

export function Page({ title, subtitle, action, children }: { title: string; subtitle: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="flex h-full flex-col">
      <header data-tauri-drag-region className="flex items-center gap-4 px-7 pt-6 pb-4">
        <div className="flex-1"><h1 className="text-2xl font-bold tracking-tight">{title}</h1><p className="muted">{subtitle}</p></div>
        {action}
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto px-7 pb-7">{children}</div>
    </section>
  );
}

export function Meter({ value, label }: { value: number; label: string }) {
  const percent = Math.min(100, Math.max(0, value));
  return (
    <div className="bar" role="progressbar" aria-label={label} aria-valuenow={Math.round(percent)} aria-valuemin={0} aria-valuemax={100}>
      <i style={{ width: `${percent}%` }} />
    </div>
  );
}

/** The app's own icon, read once its row scrolls into view. Without one, a generic window. */
export function AppIcon({ path }: { path: string | null }) {
  const [icon, setIcon] = useState<string | null>(null);
  const box = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    setIcon(null);
    if (!path || !box.current) return;
    let active = true;
    const observer = new IntersectionObserver(entries => {
      if (!entries.some(e => e.isIntersecting)) return;
      observer.disconnect();
      void appIcon(path).then(found => { if (active) setIcon(found); });
    });
    observer.observe(box.current);
    return () => { active = false; observer.disconnect(); };
  }, [path]);
  return (
    <span ref={box} aria-hidden className="grid size-7 shrink-0 place-items-center">
      {icon ? <img src={icon} alt="" className="size-7" draggable={false} /> : <AppWindow size={20} color="var(--accent)" />}
    </span>
  );
}

/** Decorative illustration; the text beside it carries the meaning. */
export const Art = ({ src, size = 128 }: { src: string; size?: number }) => (
  <img src={src} alt="" width={size} height={size} draggable={false} />
);

export const Notice = ({ children, art }: { children: ReactNode; art?: string }) => (
  <div role="status" className="card solid grid min-h-40 place-items-center p-8 text-center muted">
    <div className="grid justify-items-center gap-4">{art && <Art src={art} />}<div>{children}</div></div>
  </div>
);

type Load<T> = { state: "loading" } | { state: "error"; message: string } | { state: "ready"; data: T };

/** Runs `load` whenever it changes. `wrap` frames the loading and error states. */
export function Loaded<T>({ load, children, wrap = body => body }: {
  load: () => Promise<T>; children: (data: T) => ReactNode; wrap?: (body: ReactNode) => ReactNode;
}) {
  const [result, setResult] = useState<Load<T>>({ state: "loading" });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    setResult({ state: "loading" });
    load().then(
      data => { if (active) setResult({ state: "ready", data }); },
      error => { if (active) setResult({ state: "error", message: errorText(error) }); },
    );
    return () => { active = false; };
  }, [load, attempt]);
  if (result.state === "loading") return wrap(<Notice>Đang tải…</Notice>);
  if (result.state === "error") return wrap(
    <Notice><p>Không tải được dữ liệu. {result.message}</p><button className="pill mt-3" onClick={() => setAttempt(n => n + 1)}>Thử lại</button></Notice>,
  );
  return children(result.data);
}
