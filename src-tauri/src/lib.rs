mod ai;
mod osc;
mod storage;

use tauri::Manager;

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(osc::OscListenerState::default())
        .invoke_handler(tauri::generate_handler![
            ai::ai_detect_providers,
            ai::ai_list_local_models,
            ai::ai_chat,
            osc::osc_send,
            osc::osc_start_listener,
            osc::osc_stop_listener,
            storage::load_workspace_data,
            storage::save_workspace_data,
            storage::export_text_file,
            storage::export_png_file,
            storage::export_portfolio_bundle,
        ])
        .build(tauri::generate_context!())
        .expect("failed to build VR Forge")
        .run(|app, event| {
            if let tauri::RunEvent::Exit = event {
                let _ = app.state::<osc::OscListenerState>().stop();
            }
        });
}
