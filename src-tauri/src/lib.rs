mod ai;
mod osc;
mod project;
mod storage;
mod sys;
mod window_state;

use tauri::Manager;

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(osc::OscListenerState::default())
        .manage(ai::ChatState::default())
        .manage(project::ProjectSelection::default())
        .manage(project::ProjectScanState::default())
        .manage(window_state::WindowState::default())
        .setup(|app| {
            window_state::restore(app.handle());
            Ok(())
        })
        .on_window_event(window_state::handle_event)
        .invoke_handler(tauri::generate_handler![
            ai::ai_detect_providers,
            ai::ai_list_local_models,
            ai::ai_chat,
            ai::cancel_ai_chat,
            osc::osc_send,
            osc::osc_start_listener,
            osc::osc_stop_listener,
            osc::start_osc_recording,
            osc::stop_osc_recording,
            osc::get_osc_recording,
            osc::get_osc_recording_status,
            osc::replay_osc_recording,
            osc::list_vrchat_osc_avatars,
            project::pick_project_directory,
            project::scan_local_project,
            project::cancel_project_scan,
            project::write_project_files,
            sys::inspect_openxr_runtime,
            sys::get_system_telemetry,
            storage::load_workspace_data,
            storage::save_workspace_data,
            storage::export_text_file,
            storage::export_png_file,
            storage::save_video_file,
            storage::export_portfolio_bundle,
        ])
        .build(tauri::generate_context!())
        .expect("failed to build VR Forge")
        .run(|app, event| {
            if let tauri::RunEvent::Exit = event {
                window_state::save(app);
                let _ = app.state::<osc::OscListenerState>().stop();
            }
        });
}
