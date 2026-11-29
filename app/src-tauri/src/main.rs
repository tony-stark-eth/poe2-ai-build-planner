#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    #[cfg(desktop)]
    if std::env::args().any(|a| a == "--mcp-stdio") {
        return poe2_planner_lib::mcp_stdio();
    }
    poe2_planner_lib::run()
}
