import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { MenuPanel } from "./features/MenuPanel";
import { applyAppearance, loadAppearance } from "./services/appearance";
import { isMenuPanel } from "./services/engine";
import "./styles.css";

// Before the first paint, so the window never flashes in the other theme.
applyAppearance(loadAppearance());

createRoot(document.getElementById("root")!).render(<StrictMode>{isMenuPanel() ? <MenuPanel /> : <App />}</StrictMode>);
