mod job_object;
mod sidecar;

use serde_json::Value;
use sidecar::SidecarManager;
use std::sync::Arc;
use tauri::{Manager, RunEvent, State};

struct AppState {
    sidecar: Arc<SidecarManager>,
}

#[tauri::command]
async fn engine_command(
    state: State<'_, AppState>,
    cmd: String,
    args: Option<Value>,
) -> Result<Value, String> {
    state
        .sidecar
        .send_command(cmd, args.unwrap_or(Value::Object(Default::default())))
        .await
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            if let Some(w) = app.get_webview_window("main") {
                let _ = w.unminimize();
                let _ = w.show();
                let _ = w.set_focus();
            }
        }))
        .setup(|app| {
            let sidecar = SidecarManager::spawn(app.handle().clone())
                .map_err(|e| std::io::Error::new(std::io::ErrorKind::Other, e))?;
            app.manage(AppState { sidecar });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![engine_command])
        .build(tauri::generate_context!())
        .expect("Failed to initialize AI Steroids Tauri app");

    app.run(|app_handle, event| match event {
        RunEvent::ExitRequested { .. } | RunEvent::Exit => {
            if let Some(state) = app_handle.try_state::<AppState>() {
                state.sidecar.shutdown_graceful();
            }
        }
        _ => {}
    });
}
