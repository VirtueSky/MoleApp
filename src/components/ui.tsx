import { useEffect, useState, type ReactNode } from "react";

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

export const Notice = ({ children }: { children: ReactNode }) => (
  <div role="status" className="card solid grid min-h-40 place-items-center p-8 text-center muted">{children}</div>
);

type Load<T> = { state: "loading" } | { state: "error"; message: string } | { state: "ready"; data: T };

/** Runs `load` once on mount and renders its loading, error and ready states. */
export function Loaded<T>({ load, children }: { load: () => Promise<T>; children: (data: T) => ReactNode }) {
  const [result, setResult] = useState<Load<T>>({ state: "loading" });
  useEffect(() => {
    let active = true;
    load().then(
      data => { if (active) setResult({ state: "ready", data }); },
      error => { if (active) setResult({ state: "error", message: String(error) }); },
    );
    return () => { active = false; };
  }, [load]);
  if (result.state === "loading") return <Notice>Đang tải…</Notice>;
  if (result.state === "error") return <Notice>Không tải được dữ liệu. {result.message}</Notice>;
  return children(result.data);
}
