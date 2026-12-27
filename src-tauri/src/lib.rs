mod ai;
mod error;
mod watcher;
mod workspace;

use crate::error::{ApiError, ApiResult};
use std::ffi::OsString;
use std::path::PathBuf;
use tauri::{Emitter, Manager};
use tauri_plugin_opener::OpenerExt;

/// Returns the first command-line argument that points at an existing file.
/// Windows hands associated files to the executable as a normal positional
/// argument (for example `lorune.exe "C:\\notes\\today.md"`).
fn first_existing_file(args: impl IntoIterator<Item = OsString>) -> Option<String> {
    args.into_iter().find_map(|arg| {
        let path = PathBuf::from(arg);
        if path.is_file() {
            Some(path.to_string_lossy().into_owned())
        } else {
            None
        }
    })
}

/// Read once at startup by the frontend. Subsequent file requests arrive via
/// the single-instance `lorune:open-file` event below.
#[tauri::command]
fn startup_file() -> Option<String> {
    first_existing_file(std::env::args_os().skip(1))
}

#[tauri::command]
fn open_external_url(url: String, app: tauri::AppHandle) -> ApiResult<()> {
    let target = url.trim();
    if !(target.starts_with("https://")
        || target.starts_with("http://")
        || target.starts_with("mailto:"))
    {
        return Err(ApiError::new(
            "INVALID_URL",
            "只能打开 http、https 或 mailto 链接。",
        ));
    }
    app.opener()
        .open_url(target, None::<&str>)
        .map_err(|error| ApiError::new("OPEN_FAILED", format!("无法打开链接：{error}")))
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, argv, _cwd| {
            if let Some(path) = first_existing_file(argv.into_iter().skip(1).map(OsString::from)) {
                let _ = app.emit("lorune:open-file", path);
            }
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.unminimize();
                let _ = window.show();
                let _ = window.set_focus();
            }
        }))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .manage(workspace::WorkspaceState::new())
        .manage(watcher::WatchState::new())
        .manage(ai::AiState::new())
        .invoke_handler(tauri::generate_handler![
            startup_file,
            open_external_url,
            workspace::open_workspace,
            workspace::list_workspaces,
            workspace::remove_workspace,
            workspace::read_text_file,
            workspace::save_text_file,
            workspace::restore_text_file,
            workspace::create_text_file,
            workspace::create_folder,
            workspace::rename_entry,
            workspace::move_entry,
            workspace::trash_entry,
            workspace::read_local_image,
            workspace::get_file_meta,
            workspace::get_file_snapshot,
            ai::ai_has_api_key,
            ai::ai_set_api_key,
            ai::ai_delete_api_key,
            ai::ai_list_models,
            ai::ai_test_connection,
            ai::ai_stream,
            ai::ai_cancel,
            ai::ai_load_chat_history,
            ai::ai_save_chat_history,
            ai::ai_clear_chat_history,
        ])
        .run(tauri::generate_context!())
        .expect("error while running lorune");
}
