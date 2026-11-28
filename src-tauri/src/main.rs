#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    if std::env::args().any(|argument| argument == "--mcp") {
        std::process::exit(lanterna_lib::mcp::run_stdio());
    }
    lanterna_lib::run()
}
