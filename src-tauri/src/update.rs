//! Updates the app from its own GitHub releases. The updater installs nothing
//! that was not signed with the release key for the very version announced.

use std::{sync::Mutex, time::Duration};

use serde_json::{Value, json};
use tauri::{AppHandle, Manager, ipc::Channel};
use tauri_plugin_updater::{Update, UpdaterExt};

use crate::job::Job;

/// The update the user was last told about. Only that one can be installed.
#[derive(Default)]
pub struct Found(Mutex<Option<Update>>);

fn failed(error: impl std::fmt::Display) -> String {
    format!("update_failed: {error}")
}

#[tauri::command]
pub async fn check_update(app: AppHandle) -> Result<Option<Value>, String> {
    let updater = app.updater_builder().timeout(Duration::from_secs(20)).build().map_err(failed)?;
    let update = updater.check().await.map_err(failed)?;
    let answer = update.as_ref().map(|u| json!({ "version": u.version }));
    *app.state::<Found>().0.lock().unwrap_or_else(|e| e.into_inner()) = update;
    Ok(answer)
}

/// Downloads, verifies and installs the update, then restarts the app.
#[tauri::command]
pub async fn install_update(app: AppHandle, version: String, progress: Channel<Value>) -> Result<(), String> {
    let found = app.state::<Found>().0.lock().unwrap_or_else(|e| e.into_inner()).clone();
    let mut update = found.filter(|u| u.version == version).ok_or("stale_update")?;
    update.timeout = Some(Duration::from_secs(15 * 60));

    // Replacing the app would cut off a running removal, so neither may start
    // while the other is at work.
    let job = app.state::<Job>();
    let reserved = job.reserve()?;
    let mut done = 0;
    let bytes = update
        .download(
            |chunk, total| {
                done += chunk as u64;
                let _ = progress.send(json!({ "done": done, "total": total }));
            },
            || {},
        )
        .await
        .map_err(failed)?;
    tauri::async_runtime::spawn_blocking(move || update.install(bytes)).await.map_err(failed)?.map_err(failed)?;
    // Keep the reservation: nothing may start before the restart.
    std::mem::forget(reserved);
    crate::menu::show_window_after_restart(&app);
    app.request_restart();
    Ok(())
}
