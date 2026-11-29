//! The desktop side of the AI assistant server: settings, start and stop, and the hand-over of request bodies to the page.
//!
//! A request body goes to the main window as the event `mcp-request` `{ id, body }`; the page answers with the command
//! `mcp_reply` `{ id, body }` (`body` null for a notification).

use crate::mcp_config::{self, McpConfig};
use crate::mcp_server::{self, Forward, Reply, Running};
use serde::Serialize;
use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::mpsc::{channel, Sender};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, State};

type Pending = Arc<Mutex<HashMap<u64, Sender<Option<String>>>>>;

#[derive(Default)]
pub struct McpState {
    running: Mutex<Option<Running>>,
    pending: Pending,
    next_id: Arc<AtomicU64>,
    /// Set when the page asked for the status for the first time: it listens for requests by then.
    page_ready: Arc<AtomicBool>,
}

#[derive(Serialize, Clone)]
struct Request {
    id: u64,
    body: String,
}

#[derive(Serialize)]
pub struct Status {
    available: bool,
    enabled: bool,
    running: bool,
    port: u16,
    /// Only while the server runs.
    token: String,
    binary: String,
}

fn dir() -> Result<PathBuf, String> {
    mcp_config::config_dir().ok_or_else(|| "The app has no settings folder on this computer.".to_string())
}

fn forwarder(app: AppHandle, pending: Pending, next_id: Arc<AtomicU64>, ready: Arc<AtomicBool>) -> Forward {
    Arc::new(move |body: String| {
        // a request that comes while the page still loads waits for it
        let deadline = Instant::now() + mcp_server::ANSWER_TIMEOUT;
        while !ready.load(Ordering::SeqCst) {
            if Instant::now() >= deadline {
                return Reply::TimedOut;
            }
            std::thread::sleep(Duration::from_millis(100));
        }
        let id = next_id.fetch_add(1, Ordering::SeqCst);
        let (tx, rx) = channel();
        pending.lock().unwrap().insert(id, tx);
        let outcome = if app.emit_to("main", "mcp-request", Request { id, body }).is_err() {
            Reply::Unavailable
        } else {
            match rx.recv_timeout(deadline.saturating_duration_since(Instant::now())) {
                Ok(Some(answer)) => Reply::Json(answer),
                Ok(None) => Reply::Accepted,
                Err(_) => Reply::TimedOut,
            }
        };
        pending.lock().unwrap().remove(&id);
        outcome
    })
}

/// Starts the server on the stored settings (making a token when there is none) and stores the port it got.
fn start(app: &AppHandle, state: &McpState) -> Result<McpConfig, String> {
    let dir = dir()?;
    let mut config = mcp_config::load(&dir);
    if config.token.is_empty() {
        config.token = mcp_config::new_token();
    }
    let mut slot = state.running.lock().unwrap();
    // the old one first, so its port can be taken again
    *slot = None;
    let forward = forwarder(app.clone(), state.pending.clone(), state.next_id.clone(), state.page_ready.clone());
    let running = mcp_server::start(&mcp_config::port_candidates(config.port), config.token.clone(), forward)?;
    config.enabled = true;
    config.port = running.port;
    mcp_config::save(&dir, &config).map_err(|_| "The setting could not be saved.".to_string())?;
    *slot = Some(running);
    Ok(config)
}

/// Called once when the app starts.
pub fn start_if_enabled(app: &AppHandle, state: &McpState) {
    let Ok(dir) = dir() else { return };
    if mcp_config::load(&dir).enabled {
        if let Err(e) = start(app, state) {
            eprintln!("poe2-planner: AI assistant server did not start: {e}");
        }
    }
}

fn status(state: &McpState) -> Status {
    let config = dir().map(|d| mcp_config::load(&d)).unwrap_or_default();
    let running = state.running.lock().unwrap();
    Status {
        available: true,
        enabled: config.enabled,
        running: running.is_some(),
        port: running.as_ref().map_or(0, |r| r.port),
        token: if running.is_some() { config.token } else { String::new() },
        binary: std::env::current_exe().map(|p| p.to_string_lossy().into_owned()).unwrap_or_default(),
    }
}

#[tauri::command]
pub fn mcp_status(state: State<'_, McpState>) -> Status {
    state.page_ready.store(true, Ordering::SeqCst);
    status(&state)
}

#[tauri::command]
pub fn mcp_set_enabled(app: AppHandle, state: State<'_, McpState>, enabled: bool) -> Result<Status, String> {
    if enabled {
        start(&app, &state)?;
    } else {
        *state.running.lock().unwrap() = None;
        let dir = dir()?;
        let mut config = mcp_config::load(&dir);
        config.enabled = false;
        mcp_config::save(&dir, &config).map_err(|_| "The setting could not be saved.".to_string())?;
    }
    Ok(status(&state))
}

#[tauri::command]
pub fn mcp_reply(state: State<'_, McpState>, id: u64, body: Option<String>) {
    if let Some(tx) = state.pending.lock().unwrap().remove(&id) {
        let _ = tx.send(body);
    }
}
