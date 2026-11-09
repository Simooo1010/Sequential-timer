// Windows app shell (build step 4). The shell only loads the static web build
// from `dist/`; all timer logic stays in the shared TypeScript code.
use tauri::webview::{PermissionKind, PermissionResponse};

/// Step 4c: the web Notification API asks WebView2 for permission. The app
/// allows only notifications (the activity-end alert) and denies every other
/// web permission (camera, microphone, location and so on): the app needs none.
fn permission_response(kind: PermissionKind) -> PermissionResponse {
    match kind {
        PermissionKind::Notifications => PermissionResponse::Allow,
        _ => PermissionResponse::Deny,
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .on_permission_request(|_, kind| permission_response(kind))
        .run(tauri::generate_context!())
        .expect("error while running the Sequential timer app");
}

#[cfg(test)]
mod tests {
    use super::*;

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
