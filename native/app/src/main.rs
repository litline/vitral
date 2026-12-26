//! Vitral in a window. The page is the one of the server; this only gives it what a browser does not have: QUIC, and
//! reading and writing files without passing them through the page

#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod commands;
mod login;

use tauri::ipc::CapabilityBuilder;
use tauri::{DragDropEvent, Manager, Url, WebviewUrl, WebviewWindowBuilder, WindowEvent};

use vitral_client::Files;

use commands::App;
use login::Browser;

const WINDOW: &str = "main";
/// Another one can be chosen when it is compiled, and in development also when it is opened
const URL: &str = match option_env!("VITRAL_URL") {
    Some(url) => url,
    None => "https://vitral.xuty.dev",
};

fn url() -> Url {
    let chosen = if cfg!(debug_assertions) {
        std::env::var("VITRAL_URL").ok()
    } else {
        None
    };

    chosen
        .as_deref()
        .unwrap_or(URL)
        .parse()
        .expect("VITRAL_URL is not an address")
}

fn main() {
    tauri::Builder::default()
        // Two would write over what each other remembers
        .plugin(tauri_plugin_single_instance::init(|app, _, _| {
            if let Some(window) = app.get_webview_window(WINDOW) {
                let _ = window.unminimize();
                let _ = window.set_focus();
            }
        }))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .invoke_handler(tauri::generate_handler![
            commands::device,
            commands::connect,
            commands::link,
            commands::pick,
            commands::open_again,
            commands::on_drop,
            commands::read,
            commands::create,
            commands::resume,
            commands::put,
            commands::get,
            commands::cancel,
            commands::finish,
            commands::discard,
            commands::clean,
            commands::reveal,
        ])
        .setup(|app| {
            let url = url();
            let paths = app.path();
            let downloads = paths
                .download_dir()
                .or_else(|_| paths.home_dir().map(|home| home.join("Downloads")))?;

            app.manage(App::new(Files::new(
                paths.app_local_data_dir()?.join("files.json"),
                downloads,
            )));

            // Only the page of Vitral: the rest opens in the browser, and would have nothing
            let origin = url.origin().ascii_serialization();
            let mut capability = CapabilityBuilder::new("vitral")
                .window(WINDOW)
                .local(false)
                .remote(origin);

            for command in commands::ALL {
                capability = capability.permission(format!("allow-{}", command.replace('_', "-")));
            }

            app.add_capability(capability)?;

            app.manage(Browser::default());

            let handle = app.handle().clone();
            let window = WebviewWindowBuilder::new(app, WINDOW, WebviewUrl::App(format!("index.html?to={url}").into()))
                .title("Vitral")
                .inner_size(1200.0, 800.0)
                .min_inner_size(360.0, 480.0)
                .on_navigation(move |to| login::stays(&handle, &url, to))
                .build()?;
            let handle = app.handle().clone();

            window.on_window_event(move |event| {
                if let WindowEvent::DragDrop(DragDropEvent::Drop { paths, .. }) = event {
                    commands::dropped(&handle, paths.clone());
                }
            });

            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("the window can not be opened");
}
