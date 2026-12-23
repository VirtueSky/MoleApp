import { getCurrentWindow } from "@tauri-apps/api/window";
import { isDemo } from "./engine";

export type Theme = "system" | "light" | "dark";
export type Glass = "clear" | "normal" | "solid";
export interface Appearance { theme: Theme; glass: Glass }

const KEY = "appearance";
const themes: readonly unknown[] = ["system", "light", "dark"];
const glasses: readonly unknown[] = ["clear", "normal", "solid"];

/** Reads a saved choice; anything missing or unknown falls back to the default. */
export function parseAppearance(saved: string | null): Appearance {
  let value: Partial<Record<keyof Appearance, unknown>> = {};
  try { value = JSON.parse(saved ?? "{}") ?? {}; } catch { /* damaged: use the defaults */ }
  return {
    theme: themes.includes(value.theme) ? value.theme as Theme : "system",
    glass: glasses.includes(value.glass) ? value.glass as Glass : "normal",
  };
}

export const loadAppearance = () => parseAppearance(localStorage.getItem(KEY));

export function applyAppearance({ theme, glass }: Appearance) {
  const root = document.documentElement;
  root.style.colorScheme = theme === "system" ? "" : theme;
  root.dataset.glass = glass;
  // The native glass and the title bar follow the window, not the page.
  if (!isDemo) getCurrentWindow().setTheme(theme === "system" ? null : theme).catch(console.error);
}

export function saveAppearance(value: Appearance) {
  localStorage.setItem(KEY, JSON.stringify(value));
  applyAppearance(value);
}
