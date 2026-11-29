//! A tiny HTTP client and the stdio bridge for assistants that only start programs (`poe2-planner --mcp-stdio`).
//!
//! The bridge reads newline-delimited JSON-RPC messages from stdin, posts each to the running app and writes each answer
//! as one line to stdout. Nothing else goes to stdout.

use crate::mcp_config::{self, McpConfig};
use std::io::{BufRead, Read, Write};
use std::net::{SocketAddr, TcpStream};
use std::path::Path;
use std::time::Duration;

pub const NOT_RUNNING: &str = "PoE2 Build Planner is not running, or AI assistants are switched off there. Start it and switch them on under About.";
const NO_ANSWER: &str = "PoE2 Build Planner did not answer. Try again.";

/// One HTTP/1.1 request with `Connection: close`; returns the status and the body.
pub fn request(
    port: u16,
    method: &str,
    path: &str,
    headers: &[(&str, &str)],
    body: &[u8],
    read_timeout: Duration,
) -> std::io::Result<(u16, String)> {
    let addr = SocketAddr::from(([127, 0, 0, 1], port));
    let mut stream = TcpStream::connect_timeout(&addr, Duration::from_secs(2))?;
    stream.set_read_timeout(Some(read_timeout))?;
    let mut head = format!("{method} {path} HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nConnection: close\r\n");
    for (name, value) in headers {
        head.push_str(&format!("{name}: {value}\r\n"));
    }
    head.push_str(&format!("Content-Length: {}\r\n\r\n", body.len()));
    stream.write_all(head.as_bytes())?;
    stream.write_all(body)?;
    let mut raw = Vec::new();
    stream.read_to_end(&mut raw)?;
    let text = String::from_utf8_lossy(&raw);
    let (head, body) = text.split_once("\r\n\r\n").unwrap_or((&text, ""));
    let status = head
        .split_whitespace()
        .nth(1)
        .and_then(|s| s.parse().ok())
        .ok_or_else(|| std::io::Error::other("no HTTP status"))?;
    Ok((status, body.to_string()))
}

fn error_line(id: &serde_json::Value, code: i32, message: &str) -> String {
    serde_json::json!({ "jsonrpc": "2.0", "id": id, "error": { "code": code, "message": message } }).to_string()
}

/// What to write for one input line: `None` for nothing.
pub fn bridge_line(line: &str, dir: &Path) -> Option<String> {
    let line = line.trim();
    if line.is_empty() {
        return None;
    }
    let message: serde_json::Value = match serde_json::from_str(line) {
        Ok(v) => v,
        Err(_) => {
            return Some(error_line(&serde_json::Value::Null, -32700, "The message is not valid JSON."));
        }
    };
    // a request has an id and a method; anything else gets no answer when the app cannot be reached
    let id = message.get("id").filter(|_| message.get("method").is_some()).cloned();
    let fail = |text: &str| id.as_ref().map(|id| error_line(id, -32000, text));

    let McpConfig { enabled, port, token } = mcp_config::load(dir);
    if !enabled || port == 0 || token.is_empty() {
        return fail(NOT_RUNNING);
    }
    let auth = format!("Bearer {token}");
    let headers = [("Content-Type", "application/json"), ("Authorization", auth.as_str())];
    match request(port, "POST", "/mcp", &headers, line.as_bytes(), Duration::from_secs(160)) {
        Err(_) => fail(NOT_RUNNING),
        Ok((200, body)) => Some(body.trim().replace(['\r', '\n'], " ")),
        Ok((202, _)) => None,
        Ok((401, _)) | Ok((403, _)) => fail(NOT_RUNNING),
        Ok(_) => fail(NO_ANSWER),
    }
}

pub fn run_bridge(input: impl BufRead, mut output: impl Write, dir: &Path) -> std::io::Result<()> {
    for line in input.lines() {
        if let Some(answer) = bridge_line(&line?, dir) {
            writeln!(output, "{answer}")?;
            output.flush()?;
        }
    }
    Ok(())
}

/// Entry point of `--mcp-stdio`: no window, only the bridge. Logs go to stderr.
pub fn stdio_main() {
    let Some(dir) = mcp_config::config_dir() else {
        eprintln!("poe2-planner: no config directory");
        std::process::exit(1);
    };
    let stdin = std::io::stdin();
    let stdout = std::io::stdout();
    if let Err(e) = run_bridge(stdin.lock(), stdout.lock(), &dir) {
        eprintln!("poe2-planner: {e}");
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::net::TcpListener;
    use std::sync::mpsc;

    fn scratch(name: &str) -> std::path::PathBuf {
        let dir = std::env::temp_dir().join(format!("poe2-bridge-{name}-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    /// A local server that answers one request with `reply` and sends the request text to the test.
    fn fake_server(reply: &'static str) -> (u16, mpsc::Receiver<String>) {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let port = listener.local_addr().unwrap().port();
        let (tx, rx) = mpsc::channel();
        std::thread::spawn(move || {
            let (mut stream, _) = listener.accept().unwrap();
            let mut seen = Vec::new();
            let mut buf = [0u8; 4096];
            loop {
                let n = stream.read(&mut buf).unwrap();
                seen.extend_from_slice(&buf[..n]);
                let text = String::from_utf8_lossy(&seen).to_string();
                if let Some((head, body)) = text.split_once("\r\n\r\n") {
                    let want: usize = head
                        .lines()
                        .find_map(|l| l.to_ascii_lowercase().strip_prefix("content-length:").map(|v| v.trim().parse().unwrap()))
                        .unwrap_or(0);
                    if body.len() >= want {
                        break;
                    }
                }
                if n == 0 {
                    break;
                }
            }
            tx.send(String::from_utf8_lossy(&seen).to_string()).unwrap();
            stream.write_all(reply.as_bytes()).unwrap();
        });
        (port, rx)
    }

    fn configure(name: &str, enabled: bool, port: u16) -> std::path::PathBuf {
        let dir = scratch(name);
        mcp_config::save(&dir, &McpConfig { enabled, port, token: "tok123".into() }).unwrap();
        dir
    }

    #[test]
    fn a_request_is_posted_with_the_token_and_the_body_comes_back_as_one_line() {
        let (port, seen) = fake_server("HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nConnection: close\r\n\r\n{\"jsonrpc\":\"2.0\",\"id\":1,\"result\":{}}");
        let dir = configure("post", true, port);
        let out = bridge_line(r#"{"jsonrpc":"2.0","id":1,"method":"ping"}"#, &dir);
        assert_eq!(out.as_deref(), Some(r#"{"jsonrpc":"2.0","id":1,"result":{}}"#));
        let text = seen.recv().unwrap();
        assert!(text.starts_with("POST /mcp HTTP/1.1"));
        assert!(text.contains("Authorization: Bearer tok123"));
        assert!(text.ends_with(r#"{"jsonrpc":"2.0","id":1,"method":"ping"}"#));
    }

    #[test]
    fn a_202_writes_nothing() {
        let (port, _seen) = fake_server("HTTP/1.1 202 Accepted\r\nContent-Length: 0\r\nConnection: close\r\n\r\n");
        let dir = configure("accepted", true, port);
        assert_eq!(bridge_line(r#"{"jsonrpc":"2.0","method":"notifications/initialized"}"#, &dir), None);
    }

    #[test]
    fn nothing_listening_answers_a_request_with_an_error_and_drops_a_notification() {
        let port = {
            let l = TcpListener::bind("127.0.0.1:0").unwrap();
            l.local_addr().unwrap().port()
        };
        let dir = configure("down", true, port);
        let out = bridge_line(r#"{"jsonrpc":"2.0","id":"a","method":"tools/list"}"#, &dir).unwrap();
        let v: serde_json::Value = serde_json::from_str(&out).unwrap();
        assert_eq!(v["id"], "a");
        assert_eq!(v["error"]["message"], NOT_RUNNING);
        assert_eq!(bridge_line(r#"{"jsonrpc":"2.0","method":"notifications/initialized"}"#, &dir), None);
    }

    #[test]
    fn switched_off_or_never_set_up_is_the_same_error() {
        let dir = configure("off", false, 47821);
        let out = bridge_line(r#"{"jsonrpc":"2.0","id":2,"method":"ping"}"#, &dir).unwrap();
        assert!(out.contains(NOT_RUNNING));
        let empty = scratch("never");
        let _ = std::fs::remove_file(mcp_config::config_path(&empty));
        assert!(bridge_line(r#"{"jsonrpc":"2.0","id":2,"method":"ping"}"#, &empty).unwrap().contains(NOT_RUNNING));
    }

    #[test]
    fn a_wrong_token_is_reported_like_a_stopped_app() {
        let (port, _seen) = fake_server("HTTP/1.1 401 Unauthorized\r\nContent-Length: 0\r\nConnection: close\r\n\r\n");
        let dir = configure("denied", true, port);
        assert!(bridge_line(r#"{"jsonrpc":"2.0","id":3,"method":"ping"}"#, &dir).unwrap().contains(NOT_RUNNING));
    }

    #[test]
    fn the_loop_skips_blank_lines_and_only_writes_answers() {
        let (port, _seen) = fake_server("HTTP/1.1 200 OK\r\nConnection: close\r\n\r\n{\"id\":1}");
        let dir = configure("loop", true, port);
        let input = "\n{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"ping\"}\n";
        let mut out = Vec::new();
        run_bridge(input.as_bytes(), &mut out, &dir).unwrap();
        assert_eq!(String::from_utf8(out).unwrap(), "{\"id\":1}\n");
    }

    #[test]
    fn a_line_that_is_not_json_gets_a_parse_error() {
        let dir = configure("junk", true, 1);
        let out = bridge_line("nope", &dir).unwrap();
        let v: serde_json::Value = serde_json::from_str(&out).unwrap();
        assert_eq!(v["error"]["code"], -32700);
    }
}
