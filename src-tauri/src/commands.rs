//! The whole IPC surface. Every command is read-only and takes no path or
//! argument from the UI.

use std::time::Duration;

use serde_json::Value;
use tauri::{AppHandle, State, ipc::Channel};

use crate::engine::{self, StatusWatch, Tool};

async fn json(app: AppHandle, tool: Tool, timeout: Duration) -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(move || engine::run_json(&app, tool, timeout))
        .await
        .map_err(|e| e.to_string())?
}

// The two status commands are synchronous on purpose: Tauri then runs them in
// call order, so a stop can never overtake the start that follows it.
#[tauri::command]
pub fn watch_status(app: AppHandle, watch: State<'_, StatusWatch>, channel: Channel<Value>) -> Result<(), String> {
    watch.start(&app, channel)
}

#[tauri::command]
pub fn stop_status(watch: State<'_, StatusWatch>) {
    watch.stop();
}

#[tauri::command]
pub async fn analyze_home(app: AppHandle) -> Result<Value, String> {
    json(app, Tool::AnalyzeHome, Duration::from_secs(600)).await
}

#[tauri::command]
pub async fn list_apps(app: AppHandle) -> Result<Value, String> {
    json(app, Tool::ListApps, Duration::from_secs(180)).await
}

#[tauri::command]
pub async fn get_history(app: AppHandle) -> Result<Value, String> {
    json(app, Tool::History, Duration::from_secs(30)).await
}
