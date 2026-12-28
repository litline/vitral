//! Vitral in a window. The page is the one of the server; this only gives it what a browser does not have: QUIC, and
//! reading and writing files without passing them through the page

mod commands;
#[cfg_attr(target_os = "android", path = "login_android.rs")]
mod login;
#[cfg(target_os = "linux")]
mod menu;
#[cfg_attr(target_os = "android", path = "system_android.rs")]
mod system;

use tauri::ipc::CapabilityBuilder;
use tauri::webview::PageLoadEvent;
use tauri::{AppHandle, Manager, Url, WebviewUrl, WebviewWindowBuilder};

use tauri_plugin_opener::OpenerExt;

use vitral_client::Files;

use commands::App;

const WINDOW: &str = "main";
/// Another one can be chosen when it is compiled, and in development also when it is opened
const URL: &str = match option_env!("VITRAL_URL") {
    Some(url) => url,
    None => "https://vitral.litline.dev",
};

/// What the bar of the window does, when the page draws it
const BAR: [&str; 6] = [
    "core:window:allow-start-dragging",
    "core:window:allow-internal-toggle-maximize",
    "core:window:allow-toggle-maximize",
    "core:window:allow-is-maximized",
    "core:window:allow-minimize",
    "core:window:allow-close",
];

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

/// The window only shows Vitral. Everything else goes to the browser of the user, and so nobody writes a password here
fn stays(handle: &AppHandle, vitral: &Url, to: &Url) -> bool {
    if to.origin() == vitral.origin() {
        let enters = to.path() == "/auth/login";

        if enters {
            login::start(handle, vitral.clone());
        }

        return !enters;
    }

    match to.scheme() {
        // The first screen. In Windows and Android it has an address of its own
        "tauri" | "about" => true,
        "http" | "https" if to.host_str() == Some("tauri.localhost") => true,
        "http" | "https" => {
            let app = handle.clone();
            let to = to.to_string();

            // Android opens it in the thread that is asking this: waiting here would be forever
            tauri::async_runtime::spawn_blocking(move || app.opener().open_url(to, None::<&str>));

            false
        }
        _ => false,
    }
}

/// With what the login gave back. The page does it, and so the session is kept where the page has it. Both are letters,
/// numbers, `-` and `_`
fn enter(app: &AppHandle, code: &str, verifier: &str) {
    tell(
        app,
        &format!(
            "fetch('/auth/app', {{ method: 'POST', headers: {{ 'Content-Type': 'application/json' }}, \
             body: JSON.stringify({{ code: '{code}', verifier: '{verifier}' }}) }})\
             .then(({{ ok }}) => ok, () => false)\
             .then((ok) => location.replace(ok ? '/' : '/?login=failed'))"
        ),
    );
}

fn tell(app: &AppHandle, script: &str) {
    if let Some(window) = app.get_webview_window(WINDOW) {
        let _ = window.eval(script);
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    system::plugins(tauri::Builder::default())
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
            commands::background,
            commands::theme,
            commands::frame,
        ])
        .setup(|app| {
            let url = url();
            let handle = app.handle().clone();
            let memory = app.path().app_local_data_dir()?.join("files.json");

            // Before there is a window: the desktop looks for its icon when it appears
            #[cfg(target_os = "linux")]
            menu::register(&handle);

            app.manage(App::new(Files::new(memory, system::device(&handle)?)));
            app.manage(login::Waiting::default());

            // Only the page of Vitral: the rest opens in the browser, and would have nothing
            let origin = url.origin().ascii_serialization();
            let mut capability = CapabilityBuilder::new("vitral")
                .window(WINDOW)
                .local(false)
                .remote(origin);

            for command in commands::ALL {
                capability = capability.permission(format!("allow-{}", command.replace('_', "-")));
            }

            // The page says it in the settings: the app and the web have each one its own
            capability = capability.permission("core:app:allow-version");

            // The first screen also has the bar of the window, and nothing else
            let mut opening = CapabilityBuilder::new("opening")
                .window(WINDOW)
                .permission("allow-frame");

            for permission in BAR {
                capability = capability.permission(permission);
                opening = opening.permission(permission);
            }

            app.add_capability(capability)?;
            app.add_capability(opening)?;

            let window = WebviewWindowBuilder::new(app, WINDOW, WebviewUrl::App(format!("index.html?to={url}").into()))
                .on_navigation(move |to| stays(&handle, &url, to))
                .on_page_load(|window, page| {
                    if page.event() == PageLoadEvent::Started {
                        window.state::<App>().forget_page();
                        system::loading(&window);
                    }
                });

            system::open(window)?;

            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("the window can not be opened");
}
