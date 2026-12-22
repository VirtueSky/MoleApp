#[cfg(not(target_os = "macos"))]
compile_error!("CleanMac supports macOS only");

mod commands;
mod engine;
mod glass;
mod job;
mod plan;

use tauri::Manager;

pub fn run() {
    tauri::Builder::default()
        .manage(engine::StatusWatch::default())
        .manage(job::Job::default())
        .manage(commands::Session::default())
        .setup(|app| {
            let window = app.get_webview_window("main").ok_or("main window is missing")?;
            glass::install(&window)?;
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::watch_status,
            commands::stop_status,
            commands::analyze,
            commands::list_apps,
            commands::get_history,
            commands::scan,
            commands::apply,
            commands::cancel,
            commands::trash,
            commands::optimize_tasks,
            commands::optimize,
            commands::reveal,
            commands::full_disk_access,
            commands::open_page,
        ])
        .build(tauri::generate_context!())
        .expect("failed to start CleanMac")
        .run(|app, event| {
            if let tauri::RunEvent::Exit = event {
                app.state::<engine::StatusWatch>().stop();
                app.state::<job::Job>().kill();
            }
        });
}
