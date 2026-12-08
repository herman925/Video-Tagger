fn main() {
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(
        tauri_build::AppManifest::new().commands(&[
            "csv_folder", "choose_csv_folder", "reset_csv_folder", "export_csv", "export_xlsx",
            "save_session_json",
            "youtube_open", "youtube_snapshot", "youtube_control", "youtube_close",
        ]),
    )).expect("Tauri build configuration");
}
