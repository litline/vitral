//! What is done in one way in computers, and in another one in phones (`system_android.rs`)

use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::Duration;

use tauri::webview::WebviewWindowBuilder;
use tauri::{AppHandle, Builder, DragDropEvent, Manager, WebviewWindow, WindowEvent, Wry};
use tauri_plugin_dialog::{DialogExt, FilePath};
use tauri_plugin_opener::OpenerExt;
use tokio::sync::oneshot;

use vitral_client::Disk;

use crate::WINDOW;
use crate::commands::{Answer, Failure, Notice, give};

/// What a page has to say that it draws the bar of the window
const PATIENCE: Duration = Duration::from_secs(5);

/// The pages that have been in the window, and the last one that draws its bar
static PAGES: AtomicU64 = AtomicU64::new(0);
static DRAWN: AtomicU64 = AtomicU64::new(0);

pub fn plugins(builder: Builder<Wry>) -> Builder<Wry> {
    builder
        // Two would write over what each other remembers
        .plugin(tauri_plugin_single_instance::init(|app, _, _| {
            if let Some(window) = app.get_webview_window(WINDOW) {
                let _ = window.unminimize();
                let _ = window.set_focus();
            }
        }))
        .plugin(tauri_plugin_dialog::init())
}

pub fn device(app: &AppHandle) -> tauri::Result<Disk> {
    let paths = app.path();

    paths
        .download_dir()
        .or_else(|_| paths.home_dir().map(|home| home.join("Downloads")))
        .map(Disk::new)
}

pub fn open(window: WebviewWindowBuilder<'_, Wry, tauri::App>) -> tauri::Result<()> {
    let window = window
        .title("Vitral")
        .inner_size(1200.0, 800.0)
        .min_inner_size(360.0, 480.0)
        .decorations(false)
        .build()?;
    let handle = window.app_handle().clone();

    window.on_window_event(move |event| {
        if let WindowEvent::DragDrop(DragDropEvent::Drop { paths, .. }) = event {
            give(&handle, paths.clone());
        }
    });

    Ok(())
}

/// A page that does not load, or one of before, has no buttons: the ones of the system come back, or the window could
/// not be closed
pub fn loading(window: &WebviewWindow) {
    let page = PAGES.fetch_add(1, Ordering::SeqCst) + 1;
    let window = window.clone();

    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(PATIENCE).await;

        if PAGES.load(Ordering::SeqCst) == page && DRAWN.load(Ordering::SeqCst) != page {
            let _ = window.set_decorations(true);
        }
    });
}

pub fn frame(window: &WebviewWindow) {
    DRAWN.store(PAGES.load(Ordering::SeqCst), Ordering::SeqCst);
    let _ = window.set_decorations(false);
}

/// Nothing when the user changes its mind
pub async fn pick(app: &AppHandle, folder: bool) -> Option<Vec<PathBuf>> {
    let (tell, told) = oneshot::channel::<Option<Vec<FilePath>>>();
    let dialog = app.dialog().file();

    if folder {
        dialog.pick_folder(move |one| void(tell.send(one.map(|path| vec![path]))));
    } else {
        dialog.pick_files(move |some| void(tell.send(some)));
    }

    let chosen = told.await.ok()??;

    Some(chosen.into_iter().filter_map(|path| path.into_path().ok()).collect())
}

fn void<T>(_: T) {}

/// Opens the folder where a download is
pub async fn reveal(app: &AppHandle, place: PathBuf) -> Answer<()> {
    app.opener()
        .reveal_item_in_dir(place)
        .map_err(|_| Failure::new("NOT_SAVED"))
}

/// Computers do not stop what is behind another window
pub async fn background(_: &AppHandle, _: Option<Notice>) {}

pub async fn theme(_: &AppHandle, _: bool) {}

/// Only phones ask the user before using the network
pub async fn prepare(_: &AppHandle, _: &[String]) {}
