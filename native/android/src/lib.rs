//! What Vitral needs of Android, written in Kotlin (`kotlin/`). This only passes it to Rust

#![cfg(target_os = "android")]

use std::fs::File;
use std::io;
use std::net::SocketAddr;
use std::os::fd::FromRawFd;
use std::path::{Path, PathBuf};

use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use tauri::ipc::{Channel, InvokeResponseBody};
use tauri::plugin::{Builder, PluginHandle, TauriPlugin};
use tauri::{Manager, Runtime};

use vitral_client::{Device, Picked};

/// What happens without asking for it
#[derive(Deserialize)]
#[serde(tag = "event", rename_all = "lowercase")]
pub enum Event {
    /// Another application gives files to Vitral
    Shared { places: Vec<PathBuf> },
    /// The browser comes back from the login
    Login { code: String },
    /// It has gone to another network
    Network,
}

pub struct Android<R: Runtime>(PluginHandle<R>);

impl<R: Runtime> Clone for Android<R> {
    fn clone(&self) -> Self {
        Self(self.0.clone())
    }
}

pub trait AndroidExt<R: Runtime> {
    fn android(&self) -> &Android<R>;
}

impl<R: Runtime, M: Manager<R>> AndroidExt<R> for M {
    fn android(&self) -> &Android<R> {
        self.state::<Android<R>>().inner()
    }
}

pub fn init<R: Runtime>() -> TauriPlugin<R> {
    Builder::new("vitral-android")
        .setup(|app, api| {
            app.manage(Android(
                api.register_android_plugin("dev.xuty.vitral.android", "AndroidPlugin")?,
            ));

            Ok(())
        })
        .build()
}

#[derive(Deserialize)]
struct Places {
    places: Option<Vec<PathBuf>>,
}

#[derive(Deserialize)]
struct Entry {
    place: PathBuf,
    name: String,
    path: String,
    size: u64,
    modified: u64,
    kind: String,
}

#[derive(Deserialize)]
struct Entries {
    files: Vec<Entry>,
}

#[derive(Deserialize)]
struct Open {
    descriptor: i32,
}

#[derive(Deserialize)]
struct Created {
    place: PathBuf,
}

#[derive(Deserialize)]
struct Finished {
    name: String,
}

impl<R: Runtime> Android<R> {
    /// Also with what happened before calling this, as what the app was opened with
    pub fn listen(&self, on_event: impl Fn(Event) + Send + Sync + 'static) {
        let events: Channel<Value> = Channel::new(move |body| {
            if let InvokeResponseBody::Json(text) = body
                && let Ok(event) = serde_json::from_str(&text)
            {
                on_event(event);
            }

            Ok(())
        });

        let _ = self.0.run_mobile_plugin::<Value>("listen", json!({ "events": events }));
    }

    /// Nothing when the user changes its mind
    pub async fn pick(&self, folder: bool) -> Option<Vec<PathBuf>> {
        self.0
            .run_mobile_plugin_async::<Places>("pick", json!({ "folder": folder }))
            .await
            .ok()?
            .places
    }

    /// Opens a file in the application that the user has for it
    pub async fn show(&self, place: PathBuf) -> io::Result<()> {
        self.0
            .run_mobile_plugin_async::<Value>("show", json!({ "place": place }))
            .await
            .map(|_| ())
            .map_err(io::Error::other)
    }

    /// The app is not stopped while there is something to tell. Nothing takes the notice away
    pub async fn background(&self, notice: Option<impl Serialize>) {
        let _ = self
            .0
            .run_mobile_plugin_async::<Value>("background", json!({ "notice": notice }))
            .await;
    }

    /// Asks the user for what is missing to transfer, only once. It ends when there is an answer, whichever it is
    pub async fn prepare(&self, addresses: &[String]) {
        let addresses: Vec<String> = addresses
            .iter()
            .filter_map(|address| address.parse::<SocketAddr>().ok())
            .map(|address| address.ip().to_string())
            .collect();
        let _ = self
            .0
            .run_mobile_plugin_async::<Value>("prepare", json!({ "addresses": addresses }))
            .await;
    }

    /// The bars of the system take the colours of the page
    pub async fn theme(&self, dark: bool) {
        let _ = self
            .0
            .run_mobile_plugin_async::<Value>("theme", json!({ "dark": dark }))
            .await;
    }

    fn call<T: DeserializeOwned>(&self, command: &str, values: Value) -> io::Result<T> {
        self.0.run_mobile_plugin(command, values).map_err(io::Error::other)
    }

    fn open(&self, place: &Path, write: bool) -> io::Result<File> {
        let Open { descriptor } = self.call("open", json!({ "place": place, "write": write }))?;

        // SAFETY: Kotlin has detached it, so it is only ours
        Ok(unsafe { File::from_raw_fd(descriptor) })
    }
}

/// Places are `content://` addresses: there are no paths for what is of other applications
impl<R: Runtime> Device for Android<R> {
    fn list(&self, roots: &[PathBuf]) -> Vec<(PathBuf, Picked)> {
        let found = self.call::<Entries>("list", json!({ "places": roots }));

        found
            .map_or_else(|_| vec![], |found| found.files)
            .into_iter()
            .map(|entry| {
                // Many applications do not know what they give
                let kind = match entry.kind.as_str() {
                    "" | "application/octet-stream" => mime_guess::from_path(&entry.name)
                        .first_raw()
                        .unwrap_or_default()
                        .to_owned(),
                    _ => entry.kind,
                };
                let picked = Picked {
                    id: String::new(),
                    name: entry.name,
                    path: entry.path,
                    size: entry.size,
                    modified: entry.modified,
                    kind,
                };

                (entry.place, picked)
            })
            .collect()
    }

    fn read(&self, place: &Path) -> io::Result<File> {
        self.open(place, false)
    }

    /// Android hides it from the rest, and deletes it after a week, until it is whole
    fn create(&self, _: &str, name: &str) -> io::Result<PathBuf> {
        self.call::<Created>("create", json!({ "name": name }))
            .map(|created| created.place)
    }

    fn write(&self, place: &Path) -> io::Result<File> {
        self.open(place, true)
    }

    fn finish(&self, place: &Path, _: &str) -> io::Result<(PathBuf, String)> {
        let Finished { name } = self.call("finish", json!({ "place": place }))?;

        Ok((place.to_owned(), name))
    }

    fn delete(&self, place: &Path) {
        let _ = self.call::<Value>("delete", json!({ "place": place }));
    }

    fn forget(&self, roots: &[PathBuf]) {
        if !roots.is_empty() {
            let _ = self.call::<Value>("forget", json!({ "places": roots }));
        }
    }
}
