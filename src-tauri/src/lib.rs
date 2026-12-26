mod adb;
mod ai;
mod apk;
mod osc;
mod preview_server;
mod program;
mod project;
mod storage;
mod sys;
mod window_state;

use tauri::Manager;

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(adb::ScrcpyState::default())
        .manage(adb::AdbLogcatState::default())
        .manage(adb::AdbRecordingState::default())
        .manage(osc::OscListenerState::default())
        .manage(preview_server::PreviewServerState::default())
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
            preview_server::preview_server_start,
            preview_server::preview_server_stop,
            preview_server::preview_server_status,
            osc::osc_send,
            osc::osc_send_bundle,
            osc::osc_set_mock_rules,
            osc::osc_get_mock_rules,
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
            project::scan_unity_quest_audit,
            project::cancel_project_scan,
            project::write_project_files,
            project::save_project_zip,
            project::save_glb_file,
            project::save_unity_package,
            project::preview_unity_deploy,
            project::deploy_unity_assets,
            project::list_unity_deploy_backups,
            project::rollback_unity_deploy,
            project::read_project_text_file,
            project::apply_project_patch,
            project::list_project_patch_backups,
            project::rollback_project_patch,
            adb::detect_adb,
            adb::adb_enable_wireless,
            adb::adb_disconnect_wireless,
            adb::adb_apply_quest_tuning,
            adb::adb_sample_device_perf,
            adb::adb_inspect_apk,
            apk::inspect_apk_archive,
            adb::adb_deploy_and_launch,
            adb::detect_scrcpy,
            adb::launch_scrcpy,
            adb::stop_scrcpy,

            adb::adb_list_devices,
            adb::adb_list_device_files,
            adb::adb_pull_device_file,
            adb::adb_push_device_file,
            adb::adb_list_packages,
            adb::adb_pick_apk_file,
            adb::adb_install_apk,
            adb::adb_launch_package,
            adb::adb_uninstall_package,
            adb::adb_capture_screenshot,
            adb::adb_record_screen,
            adb::adb_setup_reverse,
            adb::adb_dump_recent_logcat,
            adb::adb_start_logcat,
            adb::adb_stop_logcat,
            sys::inspect_openxr_diagnostics,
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
                app.state::<preview_server::PreviewServerState>().shutdown();
                app.state::<adb::ScrcpyState>().stop(true);
                app.state::<adb::AdbRecordingState>().stop();
                app.state::<adb::AdbLogcatState>().stop();
                window_state::save(app);
                let _ = app.state::<osc::OscListenerState>().stop();
            }
        });
}
