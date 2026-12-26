// Windows app shell (build step 4). The shell only loads the static web build
// from `dist/`; all timer logic stays in the shared TypeScript code.
use std::io::{Read, Write};
use std::net::{Ipv4Addr, TcpListener};
use std::time::{Duration, Instant};
use tauri::webview::{PermissionKind, PermissionResponse};

/// The only page the system browser is ever opened on: the app's own web sign-in page.
const SIGN_IN_PAGE: &str = "https://stepclock.vercel.app/#/desktop-signin";
/// How long the app waits for the person to finish signing in in the browser.
const SIGN_IN_TIMEOUT: Duration = Duration::from_secs(300);

/// Step 4c: the web Notification API asks WebView2 for permission. The app
/// allows only notifications (the activity-end alert) and denies every other
/// web permission (camera, microphone, location and so on): the app needs none.
fn permission_response(kind: PermissionKind) -> PermissionResponse {
    match kind {
        PermissionKind::Notifications => PermissionResponse::Allow,
        _ => PermissionResponse::Deny,
    }
}

/// Take the query string out of a request line such as `GET /cb?a=1&b=2 HTTP/1.1`.
/// Only the `/cb` path counts; anything else (for example a favicon request) gives `None`.
fn callback_query(request: &str) -> Option<String> {
    let line = request.lines().next()?;
    let mut parts = line.split_whitespace();
    if parts.next()? != "GET" {
        return None;
    }
    let target = parts.next()?;
    let query = target.strip_prefix("/cb?")?;
    Some(query.to_string())
}

/// Only simple tokens may go into the address of the sign-in page.
fn is_plain_token(value: &str) -> bool {
    (16..=64).contains(&value.len())
        && value
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
}

fn open_in_browser(url: &str) -> Result<(), String> {
    std::process::Command::new("rundll32")
        .args(["url.dll,FileProtocolHandler", url])
        .spawn()
        .map(|_| ())
        .map_err(|e| format!("could not open the browser: {e}"))
}

/// Google sign-in for the desktop app. Google does not allow its sign-in inside an embedded
/// web view, so the app opens the system browser on its own sign-in page and waits for the
/// result on a one-time loopback address (127.0.0.1, random port, closed after one answer).
/// Returns the query string of the callback; the web side checks `state` and the token.
#[tauri::command]
async fn browser_sign_in(state: String) -> Result<String, String> {
    if !is_plain_token(&state) {
        return Err("bad state".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).map_err(|e| e.to_string())?;
        listener.set_nonblocking(true).map_err(|e| e.to_string())?;
        let port = listener.local_addr().map_err(|e| e.to_string())?.port();
        open_in_browser(&format!("{SIGN_IN_PAGE}?port={port}&state={state}"))?;
        let deadline = Instant::now() + SIGN_IN_TIMEOUT;
        loop {
            if Instant::now() > deadline {
                return Err("timeout".to_string());
            }
            let (mut stream, _) = match listener.accept() {
                Ok(pair) => pair,
                Err(_) => {
                    std::thread::sleep(Duration::from_millis(200));
                    continue;
                }
            };
            stream.set_nonblocking(false).ok();
            stream.set_read_timeout(Some(Duration::from_secs(5))).ok();
            let mut buf = [0u8; 8192];
            let n = stream.read(&mut buf).unwrap_or(0);
            let request = String::from_utf8_lossy(&buf[..n]).to_string();
            let query = callback_query(&request);
            let body = if query.is_some() {
                "<!doctype html><meta charset=utf-8><title>Step Clock</title><body style=\"font-family:sans-serif;padding:2rem\"><h1>You are signed in</h1><p>You can close this tab and go back to Step Clock.</p>"
            } else {
                ""
            };
            let status = if query.is_some() { "200 OK" } else { "404 Not Found" };
            let reply = format!(
                "HTTP/1.1 {status}\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n{body}",
                body.len()
            );
            stream.write_all(reply.as_bytes()).ok();
            if let Some(q) = query {
                return Ok(q);
            }
        }
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_updater::Builder::new().build())
        .invoke_handler(tauri::generate_handler![browser_sign_in])
        .on_permission_request(|_, kind| permission_response(kind))
        .run(tauri::generate_context!())
        .expect("error while running the Sequential timer app");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn callback_query_reads_only_the_cb_path() {
        assert_eq!(
            callback_query("GET /cb?state=abc&token=x HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n")
                .as_deref(),
            Some("state=abc&token=x")
        );
        assert_eq!(callback_query("GET /favicon.ico HTTP/1.1\r\n\r\n"), None);
        assert_eq!(callback_query("POST /cb?a=1 HTTP/1.1\r\n\r\n"), None);
        assert_eq!(callback_query(""), None);
    }

    #[test]
    fn state_must_be_a_plain_token() {
        assert!(is_plain_token("abcdEFGH12345678-_"));
        assert!(!is_plain_token("short"));
        assert!(!is_plain_token("has space has space has space"));
        assert!(!is_plain_token("a&b=c&d=eeeeeeeeeeeeeeee"));
    }

    #[test]
    fn allows_only_notifications() {
        assert!(matches!(
            permission_response(PermissionKind::Notifications),
            PermissionResponse::Allow
        ));
        assert!(matches!(
            permission_response(PermissionKind::Geolocation),
            PermissionResponse::Deny
        ));
        assert!(matches!(
            permission_response(PermissionKind::Camera),
            PermissionResponse::Deny
        ));
        assert!(matches!(
            permission_response(PermissionKind::Microphone),
            PermissionResponse::Deny
        ));
    }
}
