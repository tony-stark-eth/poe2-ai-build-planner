#[cfg(desktop)]
mod mcp;
#[cfg(desktop)]
mod mcp_bridge;
#[cfg(desktop)]
mod mcp_config;
#[cfg(desktop)]
mod mcp_server;
#[cfg(mobile)]
mod mcp_mobile;

/// `poe2-planner --mcp-stdio`: no window, only the bridge between an assistant's pipes and the running app.
#[cfg(desktop)]
pub fn mcp_stdio() {
    mcp_bridge::stdio_main()
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_opener::init());

    #[cfg(desktop)]
    let builder = builder
        .manage(mcp::McpState::default())
        .invoke_handler(tauri::generate_handler![mcp::mcp_status, mcp::mcp_set_enabled, mcp::mcp_reply])
        .on_page_load(|webview, payload| {
            use tauri::Manager;
            if webview.label() == "main" && matches!(payload.event(), tauri::webview::PageLoadEvent::Started) {
                webview.app_handle().state::<mcp::McpState>().page_loading();
            }
        })
        .setup(|app| {
            use tauri::Manager;
            mcp::start_if_enabled(app.handle(), &app.state::<mcp::McpState>());
            Ok(())
        });
    #[cfg(mobile)]
    let builder = builder.invoke_handler(tauri::generate_handler![mcp_mobile::mcp_status]);

    builder
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
