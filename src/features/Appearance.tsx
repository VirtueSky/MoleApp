import { useState } from "react";
import { loadAppearance, saveAppearance, type Appearance } from "../services/appearance";

function Choice<T extends string>({ label, value, options, onChange }: {
  label: string; value: T; options: readonly (readonly [T, string])[]; onChange: (value: T) => void;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="segments">
      {options.map(([id, text]) => (
        <label key={id}><input type="radio" name={label} checked={value === id} onChange={() => onChange(id)} />{text}</label>
      ))}
    </div>
  );
}

export function AppearanceRows() {
  const [value, setValue] = useState(loadAppearance);
  const change = (part: Partial<Appearance>) => { const next = { ...value, ...part }; setValue(next); saveAppearance(next); };
  return <>
    <div className="row"><span className="flex-1"><b className="block">Giao diện</b><span className="muted">Chọn nền sáng hoặc tối cho CleanMac</span></span>
      <Choice label="Giao diện" value={value.theme} onChange={theme => change({ theme })}
        options={[["system", "Theo hệ thống"], ["light", "Sáng"], ["dark", "Tối"]]} /></div>
    <div className="row"><span className="flex-1"><b className="block">Độ trong suốt</b><span className="muted">Nếu macOS đang bật Giảm độ trong suốt, app sẽ theo macOS</span></span>
      <Choice label="Độ trong suốt" value={value.glass} onChange={glass => change({ glass })}
        options={[["clear", "Trong hơn"], ["normal", "Vừa"], ["solid", "Tắt"]]} /></div>
  </>;
}
