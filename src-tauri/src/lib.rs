// Windows app shell (build step 4). The shell only loads the static web build
// from `dist/`; all timer logic stays in the shared TypeScript code.
#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .run(tauri::generate_context!())
        .expect("error while running the Sequential timer app");
}
