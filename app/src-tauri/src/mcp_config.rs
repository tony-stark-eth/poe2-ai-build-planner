//! `mcp.json` in the app's config directory: whether AI assistants may use the planner, on which port, with which token.

use serde::{Deserialize, Serialize};
use std::io::Write;
use std::path::{Path, PathBuf};

pub const IDENTIFIER: &str = "io.github.tony-stark-eth.poe2planner";
pub const DEFAULT_PORT: u16 = 47821;
/// How many ports after the default are tried when it is taken.
pub const PORT_SPAN: u16 = 20;

#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq, Eq)]
#[serde(default)]
pub struct McpConfig {
    pub enabled: bool,
    pub port: u16,
    pub token: String,
}

/// The app's config directory, worked out the way Tauri does, so that the stdio bridge (which has no app) finds the same file.
pub fn config_dir() -> Option<PathBuf> {
    let base = if cfg!(windows) {
        PathBuf::from(std::env::var_os("APPDATA")?)
    } else if cfg!(target_os = "macos") {
        PathBuf::from(std::env::var_os("HOME")?).join("Library/Application Support")
    } else if let Some(x) = std::env::var_os("XDG_CONFIG_HOME").filter(|v| !v.is_empty()) {
        PathBuf::from(x)
    } else {
        PathBuf::from(std::env::var_os("HOME")?).join(".config")
    };
    Some(base.join(IDENTIFIER))
}

pub fn config_path(dir: &Path) -> PathBuf {
    dir.join("mcp.json")
}

/// The stored settings; the defaults (off) when the file is missing or unreadable.
pub fn load(dir: &Path) -> McpConfig {
    std::fs::read_to_string(config_path(dir))
        .ok()
        .and_then(|text| serde_json::from_str(&text).ok())
        .unwrap_or_default()
}

/// Writes the settings; the file is for its owner only on Unix, since it holds the token.
pub fn save(dir: &Path, config: &McpConfig) -> std::io::Result<()> {
    std::fs::create_dir_all(dir)?;
    let text = serde_json::to_string_pretty(config).map_err(std::io::Error::other)?;
    let path = config_path(dir);
    let mut options = std::fs::OpenOptions::new();
    options.write(true).create(true).truncate(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::{OpenOptionsExt, PermissionsExt};
        options.mode(0o600);
        let mut file = options.open(&path)?;
        // an older file keeps its old rights through `mode`; tighten them
        file.set_permissions(std::fs::Permissions::from_mode(0o600))?;
        file.write_all(text.as_bytes())
    }
    #[cfg(not(unix))]
    {
        options.open(&path)?.write_all(text.as_bytes())
    }
}

/// 32 random bytes as 64 hex characters.
pub fn new_token() -> String {
    let mut bytes = [0u8; 32];
    getrandom::fill(&mut bytes).expect("the operating system gives random bytes");
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

/// The ports to try, in order: the stored one, the default, then the next ones.
pub fn port_candidates(stored: u16) -> Vec<u16> {
    let mut list = Vec::new();
    if stored != 0 {
        list.push(stored);
    }
    for port in DEFAULT_PORT..=DEFAULT_PORT + PORT_SPAN {
        if !list.contains(&port) {
            list.push(port);
        }
    }
    list
}

/// The first candidate for which `free` says yes (the server itself tries to bind them in the same order).
#[cfg(test)]
pub fn pick_port(stored: u16, free: impl Fn(u16) -> bool) -> Option<u16> {
    port_candidates(stored).into_iter().find(|p| free(*p))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn scratch(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("poe2-mcp-{name}-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn missing_or_broken_file_means_off() {
        let dir = scratch("missing");
        let _ = std::fs::remove_file(config_path(&dir));
        assert_eq!(load(&dir), McpConfig::default());
        std::fs::write(config_path(&dir), "not json").unwrap();
        assert_eq!(load(&dir), McpConfig::default());
        assert!(!load(&dir).enabled);
    }

    #[test]
    fn saved_settings_come_back() {
        let dir = scratch("roundtrip");
        let config = McpConfig { enabled: true, port: 47823, token: "ab".repeat(32) };
        save(&dir, &config).unwrap();
        assert_eq!(load(&dir), config);
        let text = std::fs::read_to_string(config_path(&dir)).unwrap();
        assert!(text.contains("\"enabled\": true") && text.contains("\"port\": 47823"));
    }

    #[cfg(unix)]
    #[test]
    fn the_file_is_for_its_owner() {
        use std::os::unix::fs::PermissionsExt;
        let dir = scratch("mode");
        std::fs::write(config_path(&dir), "{}").unwrap();
        std::fs::set_permissions(config_path(&dir), std::fs::Permissions::from_mode(0o644)).unwrap();
        save(&dir, &McpConfig::default()).unwrap();
        let mode = std::fs::metadata(config_path(&dir)).unwrap().permissions().mode();
        assert_eq!(mode & 0o777, 0o600);
        let fresh = scratch("mode-new");
        let _ = std::fs::remove_file(config_path(&fresh));
        save(&fresh, &McpConfig::default()).unwrap();
        assert_eq!(std::fs::metadata(config_path(&fresh)).unwrap().permissions().mode() & 0o777, 0o600);
    }

    #[test]
    fn tokens_are_64_hex_characters_and_differ() {
        let (a, b) = (new_token(), new_token());
        assert_eq!(a.len(), 64);
        assert!(a.chars().all(|c| c.is_ascii_hexdigit()));
        assert_ne!(a, b);
    }

    #[test]
    fn the_stored_port_comes_first_then_the_default_then_the_next_ones() {
        assert_eq!(pick_port(50000, |_| true), Some(50000));
        assert_eq!(pick_port(0, |_| true), Some(47821));
        assert_eq!(pick_port(50000, |p| p != 50000), Some(47821));
        assert_eq!(pick_port(50000, |p| p != 50000 && p != 47821 && p != 47822), Some(47823));
        assert_eq!(pick_port(0, |p| p == 47841), Some(47841));
        assert_eq!(pick_port(0, |p| p == 47842), None);
        assert_eq!(port_candidates(47821).len(), 21);
    }
}
