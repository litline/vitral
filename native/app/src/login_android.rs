use std::sync::Mutex;

use tauri::{AppHandle, Manager, Url};
use tauri_plugin_opener::OpenerExt;

use vitral_client::Secret;

use crate::{enter, tell};

/// The login that is waiting for the browser. A new one takes its place
#[derive(Default)]
pub struct Waiting(Mutex<Option<Secret>>);

/// Android does not let an app wait in a port while the browser is in front. The browser opens the app again instead,
/// with an address that is only of Vitral
pub fn start(app: &AppHandle, vitral: Url) {
    let app = app.clone();

    // Android opens it in the thread that is asking this: waiting here would be forever
    tauri::async_runtime::spawn_blocking(move || {
        if ask(&app, vitral).is_none() {
            tell(&app, "location.replace('/?login=failed')");
        }
    });
}

fn ask(app: &AppHandle, vitral: Url) -> Option<()> {
    let secret = Secret::new().ok()?;
    let mut page = vitral.join("/auth/login").ok()?;

    page.set_query(Some(&secret.query("android")));
    *app.state::<Waiting>().0.lock().unwrap() = Some(secret);

    // The browser of the user, with its sessions, but over the app: it goes away by itself
    app.opener().open_url(page.as_str(), Some("inAppBrowser")).ok()
}

/// Any application can send one. Without a login that waits for it, it is nothing
pub fn arrived(app: &AppHandle, code: &str) {
    if !Secret::is_code(code) {
        return;
    }

    if let Some(secret) = app.state::<Waiting>().0.lock().unwrap().take() {
        enter(app, code, secret.verifier());
    }
}
