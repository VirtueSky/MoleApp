//! Puts the system Liquid Glass material behind the transparent web view.

use objc2::MainThreadMarker;
use objc2_app_kit::{NSAutoresizingMaskOptions, NSGlassEffectView, NSWindow, NSWindowOrderingMode};
use tauri::WebviewWindow;

/// `radius` rounds the corners of a window that has no frame of its own.
pub fn install(window: &WebviewWindow, radius: Option<f64>) -> Result<(), String> {
    let main_thread = MainThreadMarker::new().ok_or("glass must be installed on the main thread")?;
    let pointer = window.ns_window().map_err(|e| e.to_string())?;
    // SAFETY: Tauri returns its live NSWindow, and `window` outlives this call.
    let ns_window = unsafe { pointer.cast::<NSWindow>().as_ref() }.ok_or("native window is missing")?;
    let content = ns_window.contentView().ok_or("content view is missing")?;

    let glass = NSGlassEffectView::new(main_thread);
    glass.setFrame(content.bounds());
    if let Some(radius) = radius {
        glass.setCornerRadius(radius);
    }
    glass.setAutoresizingMask(
        NSAutoresizingMaskOptions::ViewWidthSizable | NSAutoresizingMaskOptions::ViewHeightSizable,
    );
    content.addSubview_positioned_relativeTo(&glass, NSWindowOrderingMode::Below, None);
    Ok(())
}
