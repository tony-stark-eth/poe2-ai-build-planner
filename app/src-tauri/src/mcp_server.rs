//! The HTTP side of the MCP server: a dumb pipe on 127.0.0.1. It checks who asks and hands the body text on; the
//! protocol lives in the page (`src/tools/mcp.ts`).

use std::io::Read;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::thread::JoinHandle;
use std::time::Duration;
use tiny_http::{Header, Method, Request, Response, Server};

pub const MAX_BODY: usize = 1024 * 1024;
pub const ANSWER_TIMEOUT: Duration = Duration::from_secs(150);

/// What the page said about a body.
pub enum Reply {
    /// A JSON-RPC answer: 200.
    Json(String),
    /// A notification, nothing to say: 202.
    Accepted,
    /// No answer in time: 504.
    TimedOut,
    /// The page cannot be reached: 503.
    Unavailable,
}

/// Hands one body text to the page and waits for its answer.
pub type Forward = Arc<dyn Fn(String) -> Reply + Send + Sync>;

/// DNS rebinding protection: an `Origin` is fine when it names this computer. No `Origin` header at all passes.
pub fn origin_allowed(origin: Option<&str>) -> bool {
    let Some(origin) = origin else { return true };
    let Some(rest) = origin.strip_prefix("http://") else { return false };
    let host = rest.strip_prefix("127.0.0.1").or_else(|| rest.strip_prefix("localhost"));
    match host {
        Some("") => true,
        Some(port) => port.strip_prefix(':').is_some_and(|p| !p.is_empty() && p.len() <= 5 && p.bytes().all(|b| b.is_ascii_digit())),
        None => false,
    }
}

/// Compares without stopping at the first difference.
fn same(a: &str, b: &str) -> bool {
    a.len() == b.len() && a.bytes().zip(b.bytes()).fold(0u8, |acc, (x, y)| acc | (x ^ y)) == 0
}

pub fn token_ok(authorization: Option<&str>, token: &str) -> bool {
    !token.is_empty()
        && authorization
            .and_then(|v| v.strip_prefix("Bearer "))
            .is_some_and(|given| same(given, token))
}

/// The status a request is refused with before its body is read, or `None` when it may go on.
pub fn refuse(
    method: &str,
    path: &str,
    origin: Option<&str>,
    authorization: Option<&str>,
    content_length: Option<usize>,
    token: &str,
) -> Option<u16> {
    if path.split('?').next() != Some("/mcp") {
        return Some(404);
    }
    if method != "POST" {
        return Some(405);
    }
    if !origin_allowed(origin) {
        return Some(403);
    }
    if !token_ok(authorization, token) {
        return Some(401);
    }
    if content_length.is_some_and(|n| n > MAX_BODY) {
        return Some(413);
    }
    None
}

fn header_of<'a>(request: &'a Request, name: &str) -> Option<&'a str> {
    request.headers().iter().find(|h| h.field.as_str().as_str().eq_ignore_ascii_case(name)).map(|h| h.value.as_str())
}

fn plain(status: u16) -> Response<std::io::Empty> {
    let response = Response::empty(status);
    if status == 405 {
        return response.with_header(Header::from_bytes(&b"Allow"[..], &b"POST"[..]).unwrap());
    }
    response
}

fn handle(mut request: Request, token: &str, forward: &Forward) {
    let method = match request.method() {
        Method::Post => "POST",
        Method::Get => "GET",
        Method::Delete => "DELETE",
        _ => "OTHER",
    };
    let refused = refuse(
        method,
        request.url(),
        header_of(&request, "Origin"),
        header_of(&request, "Authorization"),
        request.body_length(),
        token,
    );
    if let Some(status) = refused {
        let _ = request.respond(plain(status));
        return;
    }
    let mut body = Vec::new();
    let read = request.as_reader().take(MAX_BODY as u64 + 1).read_to_end(&mut body);
    if read.is_err() {
        let _ = request.respond(plain(400));
        return;
    }
    if body.len() > MAX_BODY {
        let _ = request.respond(plain(413));
        return;
    }
    let Ok(text) = String::from_utf8(body) else {
        let _ = request.respond(plain(400));
        return;
    };
    let _ = match forward(text) {
        Reply::Json(answer) => request.respond(
            Response::from_string(answer)
                // one Content-Length, never chunks: the stdio bridge's small client does not decode them
                .with_chunked_threshold(usize::MAX)
                .with_header(Header::from_bytes(&b"Content-Type"[..], &b"application/json"[..]).unwrap()),
        ),
        Reply::Accepted => request.respond(plain(202)),
        Reply::TimedOut => request.respond(plain(504)),
        Reply::Unavailable => request.respond(plain(503)),
    };
}

/// A running server; dropping or stopping it closes the port.
pub struct Running {
    pub port: u16,
    stop: Arc<AtomicBool>,
    thread: Option<JoinHandle<()>>,
}

impl Running {
    pub fn stop(&mut self) {
        self.stop.store(true, Ordering::SeqCst);
        if let Some(thread) = self.thread.take() {
            let _ = thread.join();
        }
    }
}

impl Drop for Running {
    fn drop(&mut self) {
        self.stop();
    }
}

/// Binds 127.0.0.1 on the first free port of `candidates` and serves on a thread of its own.
pub fn start(candidates: &[u16], token: String, forward: Forward) -> Result<Running, String> {
    let server = candidates
        .iter()
        .find_map(|p| Server::http(("127.0.0.1", *p)).ok())
        .ok_or_else(|| "No free port for the AI assistant server.".to_string())?;
    let port = server.server_addr().to_ip().ok_or("The server has no address.")?.port();
    let stop = Arc::new(AtomicBool::new(false));
    let flag = stop.clone();
    let token: Arc<str> = token.into();
    let thread = std::thread::spawn(move || {
        while !flag.load(Ordering::SeqCst) {
            match server.recv_timeout(Duration::from_millis(200)) {
                Ok(Some(request)) => {
                    let (token, forward) = (token.clone(), forward.clone());
                    std::thread::spawn(move || handle(request, &token, &forward));
                }
                Ok(None) => {}
                Err(_) => break,
            }
        }
    });
    Ok(Running { port, stop, thread: Some(thread) })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::mcp_bridge::request;
    use std::net::TcpListener;

    #[test]
    fn origin_rule() {
        for ok in [None, Some("http://127.0.0.1"), Some("http://127.0.0.1:8080"), Some("http://localhost"), Some("http://localhost:3000")] {
            assert!(origin_allowed(ok), "{ok:?}");
        }
        for bad in [
            "https://127.0.0.1",
            "http://evil.com",
            "http://127.0.0.1.evil.com",
            "http://localhost.evil.com",
            "http://localhostx",
            "http://127.0.0.1:",
            "http://127.0.0.1:80a",
            "http://127.0.0.1:123456",
            "http://127.0.0.1@evil.com",
            "null",
            "",
            "tauri://localhost",
        ] {
            assert!(!origin_allowed(Some(bad)), "{bad}");
        }
    }

    #[test]
    fn token_rule() {
        assert!(token_ok(Some("Bearer abc"), "abc"));
        assert!(!token_ok(Some("Bearer abd"), "abc"));
        assert!(!token_ok(Some("Bearer abcd"), "abc"));
        assert!(!token_ok(Some("abc"), "abc"));
        assert!(!token_ok(Some("Basic abc"), "abc"));
        assert!(!token_ok(None, "abc"));
        assert!(!token_ok(Some("Bearer "), ""));
    }

    #[test]
    fn checks_run_in_the_order_path_method_origin_token_size() {
        let r = |m, p, o, a, n| refuse(m, p, o, a, n, "t");
        let good = Some("Bearer t");
        assert_eq!(r("POST", "/other", None, good, Some(1)), Some(404));
        assert_eq!(r("GET", "/mcp", None, good, None), Some(405));
        assert_eq!(r("DELETE", "/mcp", None, good, None), Some(405));
        assert_eq!(r("POST", "/mcp", Some("http://evil.com"), None, Some(MAX_BODY + 1)), Some(403));
        assert_eq!(r("POST", "/mcp", None, None, Some(MAX_BODY + 1)), Some(401));
        assert_eq!(r("POST", "/mcp", None, Some("Bearer x"), Some(1)), Some(401));
        assert_eq!(r("POST", "/mcp", None, good, Some(MAX_BODY + 1)), Some(413));
        assert_eq!(r("POST", "/mcp", Some("http://localhost:1"), good, Some(MAX_BODY)), None);
        assert_eq!(r("POST", "/mcp?x=1", None, good, None), None);
    }

    fn serve(reply: fn(&str) -> Reply) -> Running {
        let forward: Forward = Arc::new(move |body: String| reply(&body));
        start(&[0], "secret".into(), forward).unwrap()
    }

    fn post(port: u16, headers: &[(&str, &str)], body: &[u8]) -> (u16, String) {
        request(port, "POST", "/mcp", headers, body, Duration::from_secs(5)).unwrap()
    }

    #[test]
    fn the_server_over_a_real_socket() {
        let server = serve(|body| {
            if body.contains("\"id\"") {
                Reply::Json(format!("{{\"echo\":{}}}", body.len()))
            } else if body.contains("late") {
                Reply::TimedOut
            } else {
                Reply::Accepted
            }
        });
        let port = server.port;
        let auth = [("Authorization", "Bearer secret")];
        assert_eq!(post(port, &auth, br#"{"id":1}"#), (200, "{\"echo\":8}".to_string()));
        assert_eq!(post(port, &auth, br#"{"method":"n"}"#).0, 202);
        assert_eq!(post(port, &auth, br#"{"method":"late"}"#).0, 504);
        assert_eq!(post(port, &[], b"{}").0, 401);
        assert_eq!(post(port, &[("Authorization", "Bearer nope")], b"{}").0, 401);
        let evil = [("Authorization", "Bearer secret"), ("Origin", "http://evil.com")];
        assert_eq!(post(port, &evil, b"{}").0, 403);
        let local = [("Authorization", "Bearer secret"), ("Origin", "http://localhost:5173")];
        assert_eq!(post(port, &local, br#"{"id":2}"#).0, 200);
        let big = vec![b' '; MAX_BODY + 1];
        assert_eq!(post(port, &auth, &big).0, 413);
        let limit = vec![b' '; MAX_BODY];
        assert_eq!(post(port, &auth, &limit).0, 202);
        for method in ["GET", "DELETE"] {
            let r = request(port, method, "/mcp", &auth, b"", Duration::from_secs(5)).unwrap();
            assert_eq!(r.0, 405, "{method}");
        }
        assert_eq!(request(port, "GET", "/", &[], b"", Duration::from_secs(5)).unwrap().0, 404);
        assert_eq!(request(port, "POST", "/mcp/x", &auth, b"{}", Duration::from_secs(5)).unwrap().0, 404);
    }

    #[test]
    fn a_long_answer_comes_back_byte_for_byte_through_the_client_and_the_bridge() {
        let big = format!("{{\"text\":\"{}\"}}", "x\u{e4}".repeat(50_000));
        assert!(big.len() > 100_000);
        let answer = big.clone();
        let forward: Forward = Arc::new(move |_| Reply::Json(answer.clone()));
        let server = start(&[0], "secret".into(), forward).unwrap();
        let auth = [("Authorization", "Bearer secret")];
        let (status, body) = post(server.port, &auth, br#"{"id":1}"#);
        assert_eq!((status, body.len()), (200, big.len()));
        assert_eq!(body, big);

        let dir = std::env::temp_dir().join(format!("poe2-mcp-long-{}", std::process::id()));
        crate::mcp_config::save(
            &dir,
            &crate::mcp_config::McpConfig { enabled: true, port: server.port, token: "secret".into() },
        )
        .unwrap();
        let line = crate::mcp_bridge::bridge_line(r#"{"jsonrpc":"2.0","id":1,"method":"ping"}"#, &dir).unwrap();
        assert_eq!(line, big);
    }

    #[test]
    fn stopping_frees_the_port() {
        let mut server = serve(|_| Reply::Accepted);
        let port = server.port;
        server.stop();
        // the socket closes with the server's last thread; give the system a moment
        let freed = (0..40).any(|_| {
            TcpListener::bind(("127.0.0.1", port)).is_ok() || {
                std::thread::sleep(Duration::from_millis(50));
                false
            }
        });
        assert!(freed);
    }

    #[test]
    fn it_binds_the_first_free_candidate() {
        let busy = TcpListener::bind("127.0.0.1:0").unwrap();
        let busy_port = busy.local_addr().unwrap().port();
        let forward: Forward = Arc::new(|_| Reply::Accepted);
        let server = start(&[busy_port, 0], "t".into(), forward).unwrap();
        assert_ne!(server.port, busy_port);
    }
}
