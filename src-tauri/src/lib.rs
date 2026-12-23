#[cfg(not(target_os = "macos"))]
compile_error!("CleanMac supports macOS only");

mod commands;
mod engine;
mod glass;
mod icon;
mod job;
mod menu;
mod plan;
mod processes;
mod update;

use tauri::Manager;

pub fn run() {
    tauri::Builder::default()
        .plugin(
            tauri_plugin_autostart::Builder::new()
                .app_name("io.github.virtuesky.cleanmac")
                .arg(menu::BACKGROUND)
                .build(),
        )
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(engine::StatusWatch::default())
        .manage(job::Job::default())
        .manage(commands::Session::default())
        .manage(update::Found::default())
        .manage(menu::Panel::default())
        .setup(|app| {
            let window = app.get_webview_window("main").ok_or("main window is missing")?;
            glass::install(&window, None)?;
            menu::install(app)
        })
        .on_window_event(menu::on_window_event)
        .invoke_handler(tauri::generate_handler![
            commands::watch_status,
            commands::stop_status,
            commands::analyze,
            commands::list_apps,
            commands::app_icon,
            commands::list_processes,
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
            update::check_update,
            update::install_update,
            menu::menu_settings,
            menu::set_menu_bar,
            menu::set_open_at_login,
            menu::open_main,
            menu::close_panel,
            menu::quit,
        ])
        .build(tauri::generate_context!())
        .expect("failed to start CleanMac")
        .run(|app, event| match event {
            tauri::RunEvent::Exit => {
                app.state::<engine::StatusWatch>().stop_all();
                app.state::<job::Job>().kill();
            }
            tauri::RunEvent::Reopen { .. } => {
                if let Err(error) = menu::show_main(app) {
                    eprintln!("could not show the window: {error}");
                }
            }
            _ => {}
        });
}
