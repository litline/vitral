use std::sync::Mutex;

use tauri::async_runtime::{JoinHandle, spawn};
use tauri::{AppHandle, Manager, Url};
use tauri_plugin_opener::OpenerExt;

use vitral_client::Login;

use crate::WINDOW;

/// The login that is waiting for the browser. A new one takes its place
#[derive(Default)]
pub struct Browser(Mutex<Option<JoinHandle<()>>>);

/// The window only shows Vitral. Everything else goes to the browser of the user, and so nobody writes a password here
pub fn stays(handle: &AppHandle, vitral: &Url, to: &Url) -> bool {
    if to.origin() == vitral.origin() {
        let enters = to.path() == "/auth/login";

        if enters {
            start(handle, vitral.clone());
        }

        return !enters;
    }

    match to.scheme() {
        // The first screen. In Windows it has an address of its own
        "tauri" | "about" => true,
        "http" | "https" if to.host_str() == Some("tauri.localhost") => true,
        "http" | "https" => {
            let _ = handle.opener().open_url(to.as_str(), None::<&str>);

            false
        }
        _ => false,
    }
}

fn start(handle: &AppHandle, vitral: Url) {
    let app = handle.clone();
    let waiting = spawn(async move {
        if enter(&app, vitral).await.is_none() {
            tell(&app, "location.replace('/?login=failed')");
        }
    });

    if let Some(before) = handle.state::<Browser>().0.lock().unwrap().replace(waiting) {
        before.abort();
    }
}

async fn enter(app: &AppHandle, vitral: Url) -> Option<()> {
    let login = Login::new().await.ok()?;
    let mut page = vitral.join("/auth/login").ok()?;

    page.set_query(Some(&login.query().ok()?));
    app.opener().open_url(page.as_str(), None::<&str>).ok()?;

    let code = login.code().await?;

    // The page does it, and so the session is kept where the page has it. Both are letters, numbers, `-` and `_`
    tell(
        app,
        &format!(
            "fetch('/auth/app', {{ method: 'POST', headers: {{ 'Content-Type': 'application/json' }}, \
             body: JSON.stringify({{ code: '{code}', verifier: '{}' }}) }})\
             .then(({{ ok }}) => ok, () => false)\
             .then((ok) => location.replace(ok ? '/' : '/?login=failed'))",
            login.verifier
        ),
    );

    if let Some(window) = app.get_webview_window(WINDOW) {
        let _ = window.unminimize();
        let _ = window.set_focus();
    }

    Some(())
}

fn tell(app: &AppHandle, script: &str) {
    if let Some(window) = app.get_webview_window(WINDOW) {
        let _ = window.eval(script);
    }
}
