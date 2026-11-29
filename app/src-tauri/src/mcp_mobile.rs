//! On a phone there is no AI assistant server; the page asks and hides its section.

#[derive(serde::Serialize)]
pub struct Status {
    available: bool,
}

#[tauri::command]
pub fn mcp_status() -> Status {
    Status { available: false }
}
