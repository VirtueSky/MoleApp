#[cfg(not(target_os = "macos"))]
compile_error!("CleanMac supports macOS only");

mod commands;
mod engine;
mod glass;

use tauri::Manager;

pub fn run() {
    tauri::Builder::default()
        .manage(engine::StatusWatch::default())
        .setup(|app| {
            let window = app.get_webview_window("main").ok_or("main window is missing")?;
            glass::install(&window)?;
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::watch_status,
            commands::stop_status,
            commands::analyze_home,
            commands::list_apps,
            commands::get_history,
        ])
        .build(tauri::generate_context!())
        .expect("failed to start CleanMac")
        .run(|app, event| {
            if let tauri::RunEvent::Exit = event {
                app.state::<engine::StatusWatch>().stop();
            }
        });
}
