import { useEffect, useState } from "react";
import { errorText, menuSettings, setMenuBar, setOpenAtLogin } from "../services/engine";
import type { MenuSettings } from "../services/types";

const rows = [
  { key: "menuBar", title: "Hiện trên thanh menu", save: setMenuBar,
    hint: "Khi bật, đóng cửa sổ thì CleanMac vẫn chạy trên thanh menu. Khi tắt, đóng cửa sổ sẽ thoát app." },
  { key: "openAtLogin", title: "Mở cùng máy", save: setOpenAtLogin, hint: "Tự chạy khi bạn đăng nhập" },
] as const;

export function MenuSettingsRows() {
  const [value, setValue] = useState<MenuSettings>();
  const [problem, setProblem] = useState<string>();
  useEffect(() => { menuSettings().then(setValue, e => setProblem(errorText(e))); }, []);
  async function change(row: (typeof rows)[number], on: boolean) {
    setProblem(undefined);
    try {
      await row.save(on);
      setValue(old => old && { ...old, [row.key]: on });
    } catch (e) { setProblem(errorText(e)); }
  }
  return <>
    {rows.map(row => (
      <label className="row" key={row.key}><span className="flex-1"><b className="block">{row.title}</b><span className="muted">{row.hint}</span></span>
        <input type="checkbox" role="switch" className="switch" disabled={!value} checked={value?.[row.key] ?? false}
          onChange={e => void change(row, e.target.checked)} /></label>
    ))}
    {problem && <p role="status" className="px-4 pb-3" style={{ color: "var(--warn)" }}>{problem}</p>}
  </>;
}
