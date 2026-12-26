use std::collections::HashMap;
use std::future::Future;
use std::path::PathBuf;
use std::sync::Mutex;

use serde::{Deserialize, Serialize};
use tauri::ipc::{Channel, Response};
use tauri::{AppHandle, Manager, State};
use tauri_plugin_dialog::{DialogExt, FilePath};
use tauri_plugin_opener::OpenerExt;
use tokio::sync::oneshot;

use vitral_client::{Client, ClientError, Files, Node, Patch, Picked, Piece, SharedLink};

/// They are the ones that build.rs declares
pub const ALL: [&str; 16] = [
    "device",
    "connect",
    "link",
    "pick",
    "open_again",
    "on_drop",
    "read",
    "create",
    "resume",
    "put",
    "get",
    "cancel",
    "finish",
    "discard",
    "clean",
    "reveal",
];

pub struct App {
    client: Client,
    link: SharedLink,
    files: Files,
    /// Parts that are moving, by the name that the page gives them
    moving: Mutex<HashMap<String, oneshot::Sender<()>>>,
    dropped: Mutex<Option<Channel<Chosen>>>,
}

impl App {
    pub fn new(files: Files) -> Self {
        Self {
            client: Client::default(),
            link: SharedLink::default(),
            files,
            moving: Mutex::default(),
            dropped: Mutex::default(),
        }
    }

    /// Until it ends or the page cancels it
    async fn cancellable<T>(&self, lane: &str, work: impl Future<Output = Result<T, Failure>>) -> Result<T, Failure> {
        let (cancel, cancelled) = oneshot::channel();

        self.moving.lock().unwrap().insert(lane.to_owned(), cancel);
        let result = tokio::select! {
            result = work => result,
            _ = cancelled => Err(Failure::new("LOST")),
        };
        self.moving.lock().unwrap().remove(lane);

        result
    }
}

/// What the page knows of an error: its codes, or `LOST`, `BLOCKED`, `UNREADABLE` and `NOT_SAVED`
#[derive(Debug, Serialize)]
pub struct Failure {
    code: String,
}

impl Failure {
    fn new(code: &str) -> Self {
        Self { code: code.to_owned() }
    }
}

impl From<ClientError> for Failure {
    fn from(error: ClientError) -> Self {
        match error {
            ClientError::Refused(code) => Self::new(code.as_str()),
            ClientError::Lost => Self::new("LOST"),
            ClientError::Blocked => Self::new("BLOCKED"),
            ClientError::Unreadable(_) => Self::new("UNREADABLE"),
            ClientError::NotSaved(_) => Self::new("NOT_SAVED"),
        }
    }
}

fn unreadable(_: std::io::Error) -> Failure {
    Failure::new("UNREADABLE")
}

fn not_saved(_: std::io::Error) -> Failure {
    Failure::new("NOT_SAVED")
}

type Answer<T> = Result<T, Failure>;

#[derive(Clone, Serialize)]
pub struct Chosen {
    /// To find them again in another visit
    roots: Vec<String>,
    files: Vec<Picked>,
}

#[derive(Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LinkState {
    alive: bool,
    direct: bool,
    /// Milliseconds
    round_trip: Option<u64>,
}

#[derive(Deserialize)]
pub struct PagePatch {
    offset: u64,
    bytes: Vec<u8>,
}

/// Where a part is in its file
#[derive(Deserialize)]
pub struct Place {
    token: String,
    part: u64,
    /// The one of `pick`, or the one of `create`
    file: String,
    offset: u64,
    length: u64,
}

#[tauri::command]
pub fn device(app: State<'_, App>) -> String {
    app.client.id()
}

#[tauri::command]
pub async fn connect(app: State<'_, App>, node: Node, ticket: String) -> Answer<()> {
    app.link.open(&app.client, &node, ticket).await?;

    Ok(())
}

#[tauri::command]
pub async fn link(app: State<'_, App>) -> Answer<LinkState> {
    Ok(app.link.get().await.map_or_else(LinkState::default, |link| LinkState {
        alive: true,
        direct: link.is_direct(),
        round_trip: link.round_trip().map(|time| time.as_millis() as u64),
    }))
}

/// Folders can have thousands of files: the window goes on meanwhile
async fn choose(app: &AppHandle, paths: Vec<PathBuf>) -> Answer<Chosen> {
    let app = app.clone();
    let work = move || app.state::<App>().files.pick(paths);
    let (roots, files) = tauri::async_runtime::spawn_blocking(work)
        .await
        .map_err(|_| Failure::new("UNREADABLE"))?
        .map_err(unreadable)?;

    Ok(Chosen { roots, files })
}

/// Nothing when the user changes its mind
#[tauri::command]
pub async fn pick(handle: AppHandle, folder: bool) -> Answer<Option<Chosen>> {
    let (tell, told) = oneshot::channel::<Option<Vec<FilePath>>>();
    let dialog = handle.dialog().file();

    if folder {
        dialog.pick_folder(move |one| void(tell.send(one.map(|path| vec![path]))));
    } else {
        dialog.pick_files(move |some| void(tell.send(some)));
    }

    let Ok(Some(chosen)) = told.await else {
        return Ok(None);
    };
    let paths = chosen.into_iter().filter_map(|path| path.into_path().ok()).collect();

    choose(&handle, paths).await.map(Some)
}

fn void<T>(_: T) {}

#[tauri::command]
pub async fn open_again(handle: AppHandle, roots: Vec<String>) -> Answer<Vec<Picked>> {
    tauri::async_runtime::spawn_blocking(move || handle.state::<App>().files.open_again(&roots))
        .await
        .map_err(|_| Failure::new("UNREADABLE"))
}

/// Tells the page what is dropped in the window. Only the last one that asks
#[tauri::command]
pub fn on_drop(app: State<'_, App>, chosen: Channel<Chosen>) {
    *app.dropped.lock().unwrap() = Some(chosen);
}

pub fn dropped(handle: &AppHandle, paths: Vec<PathBuf>) {
    let handle = handle.clone();

    tauri::async_runtime::spawn(async move {
        if let Ok(chosen) = choose(&handle, paths).await {
            let channel = handle.state::<App>().dropped.lock().unwrap().clone();

            if let Some(channel) = channel {
                let _ = channel.send(chosen);
            }
        }
    });
}

#[tauri::command]
pub async fn read(handle: AppHandle, file: String, offset: u64, length: u64) -> Answer<Response> {
    let work = move || handle.state::<App>().files.read(&file, offset, length);
    let data = tauri::async_runtime::spawn_blocking(work)
        .await
        .map_err(|_| Failure::new("UNREADABLE"))?;

    Ok(Response::new(data.map_err(unreadable)?))
}

#[tauri::command]
pub async fn create(app: State<'_, App>, name: String) -> Answer<String> {
    app.files.create(&name).map_err(not_saved)
}

/// Whether a download of another visit is still there
#[tauri::command]
pub async fn resume(app: State<'_, App>, target: String) -> Answer<()> {
    app.files.target(&target).map(|_| ()).map_err(not_saved)
}

#[tauri::command]
pub async fn put(
    app: State<'_, App>,
    lane: String,
    place: Place,
    patches: Vec<PagePatch>,
    moved: Channel<u64>,
) -> Answer<()> {
    let link = app.link.get().await.ok_or_else(|| Failure::new("LOST"))?;
    let path = app.files.path(&place.file).map_err(unreadable)?;
    let piece = Piece {
        path: &path,
        offset: place.offset,
        length: place.length,
    };
    let patches: Vec<Patch> = patches
        .into_iter()
        .map(|PagePatch { offset, bytes }| Patch { offset, bytes })
        .collect();
    let progress = Progress::new(moved);

    app.cancellable(&lane, async {
        link.put(place.token, place.part, piece, &patches, |bytes| progress.add(bytes))
            .await?;
        progress.end();

        Ok(())
    })
    .await
}

#[tauri::command]
pub async fn get(app: State<'_, App>, lane: String, place: Place, moved: Channel<u64>) -> Answer<()> {
    let link = app.link.get().await.ok_or_else(|| Failure::new("LOST"))?;
    let path = app.files.target(&place.file).map_err(not_saved)?;
    let piece = Piece {
        path: &path,
        offset: place.offset,
        length: place.length,
    };
    let progress = Progress::new(moved);

    app.cancellable(&lane, async {
        link.get(place.token, place.part, piece, |bytes| progress.add(bytes))
            .await?;
        progress.end();

        Ok(())
    })
    .await
}

/// A message for each piece would keep the page busy
struct Progress {
    channel: Channel<u64>,
    pending: Mutex<u64>,
}

impl Progress {
    const ENOUGH: u64 = 1 << 20;

    fn new(channel: Channel<u64>) -> Self {
        Self {
            channel,
            pending: Mutex::new(0),
        }
    }

    fn add(&self, bytes: u64) {
        let mut pending = self.pending.lock().unwrap();
        *pending += bytes;

        if *pending >= Self::ENOUGH {
            let _ = self.channel.send(std::mem::take(&mut pending));
        }
    }

    fn end(&self) {
        let _ = self.channel.send(std::mem::take(&mut *self.pending.lock().unwrap()));
    }
}

#[tauri::command]
pub fn cancel(app: State<'_, App>, lane: String) {
    if let Some(cancel) = app.moving.lock().unwrap().remove(&lane) {
        let _ = cancel.send(());
    }
}

/// Returns the name it has in the folder of downloads
#[tauri::command]
pub async fn finish(app: State<'_, App>, target: String, size: u64) -> Answer<String> {
    app.files.finish(&target, size).map_err(not_saved)
}

#[tauri::command]
pub async fn discard(app: State<'_, App>, target: String) -> Answer<()> {
    app.files.discard(&target).map_err(not_saved)
}

/// Forgets everything that another visit left, except what is still of use
#[tauri::command]
pub async fn clean(app: State<'_, App>, keep: Vec<String>) -> Answer<()> {
    app.files.clean(&keep).map_err(not_saved)
}

/// Opens the folder where a download is
#[tauri::command]
pub async fn reveal(handle: AppHandle, target: String) -> Answer<()> {
    let path = handle.state::<App>().files.finished(&target).map_err(not_saved)?;

    handle
        .opener()
        .reveal_item_in_dir(path)
        .map_err(|_| Failure::new("NOT_SAVED"))
}
