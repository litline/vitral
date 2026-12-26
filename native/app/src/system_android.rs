//! The same as `system.rs`, for phones. What needs Android itself is in `native/android`

use std::path::PathBuf;

use tauri::webview::WebviewWindowBuilder;
use tauri::{AppHandle, Builder, Manager, WebviewWindow, Wry};
use tauri_plugin_vitral_android::{Android, AndroidExt, Event};

use crate::commands::{Answer, App, Notice, give, not_saved};
use crate::login;

pub fn plugins(builder: Builder<Wry>) -> Builder<Wry> {
    builder.plugin(tauri_plugin_vitral_android::init())
}

pub fn device(app: &AppHandle) -> tauri::Result<Android<Wry>> {
    Ok(app.android().clone())
}

pub fn open(window: WebviewWindowBuilder<'_, Wry, tauri::App>) -> tauri::Result<()> {
    let app = window.build()?.app_handle().clone();
    let handle = app.clone();

    app.android().listen(move |event| match event {
        Event::Shared { places } => give(&handle, places),
        Event::Login { code } => login::arrived(&handle, &code),
        Event::Network => {
            let handle = handle.clone();

            tauri::async_runtime::spawn(async move { handle.state::<App>().network_changed().await });
        }
    });

    Ok(())
}

/// Phones do not have windows
pub fn loading(_: &WebviewWindow) {}

pub fn frame(_: &WebviewWindow) {}

pub async fn pick(app: &AppHandle, folder: bool) -> Option<Vec<PathBuf>> {
    app.android().pick(folder).await
}

/// Phones do not have a window for a folder
pub async fn reveal(app: &AppHandle, place: PathBuf) -> Answer<()> {
    app.android().show(place).await.map_err(not_saved)
}

pub async fn background(app: &AppHandle, notice: Option<Notice>) {
    app.android().background(notice).await;
}

pub async fn theme(app: &AppHandle, dark: bool) {
    app.android().theme(dark).await;
}

pub async fn prepare(app: &AppHandle, addresses: &[String]) {
    app.android().prepare(addresses).await;
}
