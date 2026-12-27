use std::sync::Mutex;

use tauri::async_runtime::{JoinHandle, spawn};
use tauri::{AppHandle, Manager, Url};
use tauri_plugin_opener::OpenerExt;

use vitral_client::Login;

use crate::{WINDOW, enter, tell};

const FONT: &[u8] = include_bytes!("../ui/saira.woff2");

/// The login that is waiting for the browser. A new one takes its place
#[derive(Default)]
pub struct Waiting(Mutex<Option<JoinHandle<()>>>);

pub fn start(handle: &AppHandle, vitral: Url) {
    let app = handle.clone();
    let waiting = spawn(async move {
        if ask(&app, vitral).await.is_none() {
            tell(&app, "location.replace('/?login=failed')");
        }
    });

    if let Some(before) = handle.state::<Waiting>().0.lock().unwrap().replace(waiting) {
        before.abort();
    }
}

async fn ask(app: &AppHandle, vitral: Url) -> Option<()> {
    let login = Login::new(FONT).await.ok()?;
    let mut page = vitral.join("/auth/login").ok()?;

    page.set_query(Some(&login.query().ok()?));
    app.opener().open_url(page.as_str(), None::<&str>).ok()?;

    enter(app, &login.code().await?, login.secret.verifier());

    if let Some(window) = app.get_webview_window(WINDOW) {
        let _ = window.unminimize();
        let _ = window.set_focus();
    }

    Some(())
}
