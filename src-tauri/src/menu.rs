//! The menu bar item, the panel it opens, and hiding instead of quitting when
//! the main window closes.

use std::{
    fs,
    path::PathBuf,
    sync::Mutex,
    thread,
    time::{Duration, Instant},
};

use serde_json::{Value, json};
use tauri::{
    ActivationPolicy, App, AppHandle, Emitter, LogicalPosition, Manager, PhysicalPosition, PhysicalSize, Rect, State,
    WebviewUrl, WebviewWindow, WebviewWindowBuilder, Window, WindowEvent, include_image,
    tray::{MouseButtonState, TrayIconBuilder, TrayIconEvent},
};
use tauri_plugin_autostart::ManagerExt;

use crate::{engine::StatusWatch, glass, job::Job};

/// Passed by the login item, so that logging in does not open a window.
pub const BACKGROUND: &str = "--background";

const MAIN: &str = "main";
const PANEL: &str = "menu";
/// In points. The content of the panel is laid out for exactly this size.
const WIDTH: f64 = 340.0;
const HEIGHT: f64 = 452.0;
const GAP: f64 = 6.0;

/// When the panel was last hidden.
#[derive(Default)]
pub struct Panel(Mutex<Option<Instant>>);

type Setup = Result<(), Box<dyn std::error::Error>>;

pub fn install(app: &App) -> Setup {
    let app = app.handle();
    TrayIconBuilder::with_id(MAIN)
        .icon_templated(include_image!("icons/menu-bar.png"))
        .tooltip("CleanMac")
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click { button_state: MouseButtonState::Up, rect, .. } = event {
                report(toggle_panel(tray.app_handle(), rect));
            }
        })
        .build(app)?;

    let saved = Saved::load(app);
    if !saved.menu_bar {
        set_tray_visible(app, false)?;
    }
    let quiet = saved.menu_bar && !saved.show_window_once && std::env::args().any(|a| a == BACKGROUND);
    if saved.show_window_once {
        report(Saved { show_window_once: false, ..saved }.store(app));
    }
    if quiet {
        app.set_activation_policy(ActivationPolicy::Accessory)?;
    } else {
        show_main(app)?;
    }
    Ok(())
}

pub fn on_window_event(window: &Window, event: &WindowEvent) {
    let app = window.app_handle();
    match (window.label(), event) {
        (MAIN, WindowEvent::CloseRequested { api, .. }) => {
            // Without the menu bar item there would be no way back to a hidden window.
            if !Saved::load(app).menu_bar {
                return app.exit(0);
            }
            api.prevent_close();
            if window.is_fullscreen().unwrap_or(false) {
                // Hiding a full screen window leaves its empty space behind.
                report(window.set_fullscreen(false));
                let app = app.clone();
                thread::spawn(move || {
                    thread::sleep(Duration::from_secs(1));
                    report(hide_main(&app));
                });
            } else {
                report(hide_main(app));
            }
        }
        (PANEL, WindowEvent::Focused(false)) => report(hide_panel(app)),
        _ => {}
    }
}

/// Also runs when the user opens the app again from Finder, Spotlight or the Dock.
pub fn show_main(app: &AppHandle) -> tauri::Result<()> {
    let Some(window) = app.get_webview_window(MAIN) else { return Ok(()) };
    app.set_activation_policy(ActivationPolicy::Regular)?;
    window.show()?;
    window.unminimize()?;
    window.set_focus()?;
    app.emit_to(MAIN, "visible", true)
}

fn hide_main(app: &AppHandle) -> tauri::Result<()> {
    let Some(window) = app.get_webview_window(MAIN) else { return Ok(()) };
    window.hide()?;
    went_away(app, MAIN)?;
    // Leaves the Dock; only the menu bar item stays.
    app.set_activation_policy(ActivationPolicy::Accessory)
}

/// A hidden page may be suspended before it can say so, so its live numbers stop here.
fn went_away(app: &AppHandle, label: &str) -> tauri::Result<()> {
    app.state::<StatusWatch>().stop(label);
    app.emit_to(label, "visible", false)
}

fn hide_panel(app: &AppHandle) -> tauri::Result<()> {
    let Some(window) = app.get_webview_window(PANEL) else { return Ok(()) };
    if !window.is_visible()? {
        return Ok(());
    }
    window.hide()?;
    *app.state::<Panel>().0.lock().unwrap_or_else(|e| e.into_inner()) = Some(Instant::now());
    went_away(app, PANEL)
}

fn toggle_panel(app: &AppHandle, item: Rect) -> tauri::Result<()> {
    let window = match app.get_webview_window(PANEL) {
        Some(window) => window,
        None => create_panel(app)?,
    };
    if window.is_visible()? {
        return hide_panel(app);
    }
    // Pressing the item takes the focus away and hides the panel before this
    // click arrives. That click meant "close".
    let hidden = *app.state::<Panel>().0.lock().unwrap_or_else(|e| e.into_inner());
    if hidden.is_some_and(|at| at.elapsed() < Duration::from_millis(400)) {
        return Ok(());
    }
    place(app, &window, item)?;
    window.show()?;
    window.set_focus()?;
    app.emit_to(PANEL, "visible", true)
}

fn create_panel(app: &AppHandle) -> tauri::Result<WebviewWindow> {
    let window = WebviewWindowBuilder::new(app, PANEL, WebviewUrl::default())
        .title("CleanMac")
        .inner_size(WIDTH, HEIGHT)
        .resizable(false)
        .decorations(false)
        .transparent(true)
        .always_on_top(true)
        .visible_on_all_workspaces(true)
        .accept_first_mouse(true)
        .visible(false)
        .build()?;
    report(glass::install(&window, Some(20.0)));
    Ok(window)
}

/// Puts the panel under the menu bar item, inside the screen that shows it.
fn place(app: &AppHandle, window: &WebviewWindow, item: Rect) -> tauri::Result<()> {
    // The event is already in physical pixels, so this scale changes nothing.
    let at: PhysicalPosition<f64> = item.position.to_physical(1.0);
    let size: PhysicalSize<f64> = item.size.to_physical(1.0);
    let (x, y) = (at.x + size.width / 2.0, at.y + size.height / 2.0);
    let monitors = app.available_monitors()?;
    let holds = |m: &&tauri::Monitor| {
        let (left, top) = (f64::from(m.position().x), f64::from(m.position().y));
        (left..left + f64::from(m.size().width)).contains(&x) && (top..top + f64::from(m.size().height)).contains(&y)
    };
    let Some(monitor) = monitors.iter().find(holds).or(monitors.first()) else { return Ok(()) };
    let scale = monitor.scale_factor();
    let left = f64::from(monitor.position().x) / scale;
    let right = left + f64::from(monitor.size().width) / scale;
    window.set_position(LogicalPosition::new(panel_x(x / scale, left, right), (at.y + size.height) / scale + GAP))
}

fn panel_x(center: f64, left: f64, right: f64) -> f64 {
    (center - WIDTH / 2.0).min(right - WIDTH - GAP).max(left + GAP)
}

fn set_tray_visible(app: &AppHandle, visible: bool) -> tauri::Result<()> {
    app.tray_by_id(MAIN).map_or(Ok(()), |tray| tray.set_visible(visible))
}

fn report<E: std::fmt::Display>(result: Result<(), E>) {
    if let Err(error) = result {
        eprintln!("menu bar: {error}");
    }
}

#[derive(Clone, Copy, Debug, PartialEq)]
struct Saved {
    menu_bar: bool,
    show_window_once: bool,
}

impl Saved {
    fn file(app: &AppHandle) -> tauri::Result<PathBuf> {
        Ok(app.path().app_config_dir()?.join("settings.json"))
    }

    fn load(app: &AppHandle) -> Self {
        Self::parse(&Self::file(app).ok().and_then(|file| fs::read(file).ok()).unwrap_or_default())
    }

    /// A missing or damaged file means the defaults.
    fn parse(bytes: &[u8]) -> Self {
        let value: Value = serde_json::from_slice(bytes).unwrap_or_default();
        Self {
            menu_bar: value["menuBar"].as_bool().unwrap_or(true),
            show_window_once: value["showWindowOnce"].as_bool().unwrap_or(false),
        }
    }

    fn to_json(self) -> Value {
        json!({ "menuBar": self.menu_bar, "showWindowOnce": self.show_window_once })
    }

    fn store(self, app: &AppHandle) -> Result<(), String> {
        let file = Self::file(app).map_err(|e| e.to_string())?;
        let folder = file.parent().ok_or("settings folder is missing")?;
        fs::create_dir_all(folder).and_then(|()| fs::write(&file, self.to_json().to_string())).map_err(|e| e.to_string())
    }
}

/// A restart repeats the arguments of this run, so after an update an app that
/// was started at login would come back without its window.
pub fn show_window_after_restart(app: &AppHandle) {
    report(Saved { show_window_once: true, ..Saved::load(app) }.store(app));
}

#[tauri::command]
pub fn menu_settings(app: AppHandle) -> Result<Value, String> {
    let at_login = app.autolaunch().is_enabled().map_err(|e| e.to_string())?;
    Ok(json!({ "menuBar": Saved::load(&app).menu_bar, "openAtLogin": at_login }))
}

#[tauri::command]
pub fn set_menu_bar(app: AppHandle, on: bool) -> Result<(), String> {
    Saved { menu_bar: on, ..Saved::load(&app) }.store(&app)?;
    set_tray_visible(&app, on).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn set_open_at_login(app: AppHandle, on: bool) -> Result<(), String> {
    let login = app.autolaunch();
    if on { login.enable() } else { login.disable() }.map_err(|e| e.to_string())
}

/// Opens the main window, on `page` if one is given. The page itself ignores unknown names.
#[tauri::command]
pub fn open_main(app: AppHandle, page: Option<String>) -> Result<(), String> {
    hide_panel(&app)
        .and_then(|()| show_main(&app))
        .and_then(|()| page.map_or(Ok(()), |page| app.emit_to(MAIN, "open", page)))
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn close_panel(app: AppHandle) -> Result<(), String> {
    hide_panel(&app).map_err(|e| e.to_string())
}

/// Refuses while a scan, removal or update runs: quitting would cut it off, and
/// from the panel the user cannot see it.
#[tauri::command]
pub fn quit(app: AppHandle, job: State<'_, Job>) -> Result<(), String> {
    drop(job.reserve()?);
    app.exit(0);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn panel_stays_inside_its_screen() {
        assert_eq!(panel_x(700.0, 0.0, 1512.0), 530.0);
        assert_eq!(panel_x(1500.0, 0.0, 1512.0), 1512.0 - WIDTH - GAP);
        assert_eq!(panel_x(-1900.0, -1920.0, 0.0), -1920.0 + GAP);
    }

    #[test]
    fn settings_survive_a_round_trip_and_damage() {
        let saved = Saved { menu_bar: false, show_window_once: true };
        assert_eq!(Saved::parse(saved.to_json().to_string().as_bytes()), saved);
        let defaults = Saved { menu_bar: true, show_window_once: false };
        assert_eq!(Saved::parse(b""), defaults);
        assert_eq!(Saved::parse(b"{ broken"), defaults);
    }
}
