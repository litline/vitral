use std::collections::HashMap;
use std::future::Future;
use std::path::PathBuf;
use std::sync::Mutex;

use serde::{Deserialize, Serialize};
use tauri::ipc::{Channel, Response};
use tauri::{AppHandle, Manager, State, WebviewWindow};
use tokio::sync::oneshot;

use vitral_client::{Client, ClientError, Files, Node, Patch, Picked, Piece, SharedLink};

use crate::system;

/// They are the ones that build.rs declares
pub const ALL: [&str; 19] = [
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
    "background",
    "theme",
    "frame",
];

pub struct App {
    client: Client,
    link: SharedLink,
    files: Files,
    /// Parts that are moving, by the name that the page gives them
    moving: Mutex<HashMap<String, oneshot::Sender<()>>>,
    given: Mutex<Given>,
}

/// What arrives without the page asking for it: dropped in the window, or shared by another application
#[derive(Default)]
struct Given {
    page: Option<Channel<Chosen>>,
    /// It arrived before the page
    waiting: Option<Chosen>,
}

impl App {
    pub fn new(files: Files) -> Self {
        Self {
            client: Client::default(),
            link: SharedLink::default(),
            files,
            moving: Mutex::default(),
            given: Mutex::default(),
        }
    }

    /// The page that was there is not the one that is coming
    pub fn forget_page(&self) {
        self.given.lock().unwrap().page = None;
    }

    #[cfg(target_os = "android")]
    pub async fn network_changed(&self) {
        self.client.network_changed().await;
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
    pub fn new(code: &str) -> Self {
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

pub fn not_saved(_: std::io::Error) -> Failure {
    Failure::new("NOT_SAVED")
}

pub type Answer<T> = Result<T, Failure>;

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
pub async fn connect(handle: AppHandle, app: State<'_, App>, node: Node, ticket: String) -> Answer<()> {
    system::prepare(&handle, &node.addresses).await;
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

/// Reading and writing can take a while, and the window goes on meanwhile
async fn with_files<T: Send + 'static>(
    app: &AppHandle,
    work: impl FnOnce(&Files) -> std::io::Result<T> + Send + 'static,
) -> std::io::Result<T> {
    let app = app.clone();

    tauri::async_runtime::spawn_blocking(move || work(&app.state::<App>().files))
        .await
        .map_err(std::io::Error::other)?
}

async fn choose(app: &AppHandle, paths: Vec<PathBuf>) -> Answer<Chosen> {
    let (roots, files) = with_files(app, move |files| files.pick(paths))
        .await
        .map_err(unreadable)?;

    Ok(Chosen { roots, files })
}

/// Nothing when the user changes its mind
#[tauri::command]
pub async fn pick(handle: AppHandle, folder: bool) -> Answer<Option<Chosen>> {
    match system::pick(&handle, folder).await {
        Some(paths) => choose(&handle, paths).await.map(Some),
        None => Ok(None),
    }
}

#[tauri::command]
pub async fn open_again(handle: AppHandle, roots: Vec<String>) -> Answer<Vec<Picked>> {
    with_files(&handle, move |files| Ok(files.open_again(&roots)))
        .await
        .map_err(unreadable)
}

/// Tells the page what is given to the window. Only the last one that asks
#[tauri::command]
pub fn on_drop(app: State<'_, App>, chosen: Channel<Chosen>) {
    let mut given = app.given.lock().unwrap();

    if let Some(waiting) = given.waiting.take() {
        let _ = chosen.send(waiting);
    }

    given.page = Some(chosen);
}

pub fn give(handle: &AppHandle, paths: Vec<PathBuf>) {
    let handle = handle.clone();

    tauri::async_runtime::spawn(async move {
        if let Ok(chosen) = choose(&handle, paths).await {
            let app = handle.state::<App>();
            let mut given = app.given.lock().unwrap();

            match &given.page {
                Some(page) => {
                    let _ = page.send(chosen);
                }
                None => given.waiting = Some(chosen),
            }
        }
    });
}

#[tauri::command]
pub async fn read(handle: AppHandle, file: String, offset: u64, length: u64) -> Answer<Response> {
    with_files(&handle, move |files| files.read(&file, offset, length))
        .await
        .map(Response::new)
        .map_err(unreadable)
}

#[tauri::command]
pub async fn create(handle: AppHandle, name: String) -> Answer<String> {
    with_files(&handle, move |files| files.create(&name))
        .await
        .map_err(not_saved)
}

/// Whether a download of another visit is still there
#[tauri::command]
pub async fn resume(handle: AppHandle, target: String) -> Answer<()> {
    with_files(&handle, move |files| files.target(&target).map(|_| ()))
        .await
        .map_err(not_saved)
}

#[tauri::command]
pub async fn put(
    handle: AppHandle,
    app: State<'_, App>,
    lane: String,
    place: Place,
    patches: Vec<PagePatch>,
    moved: Channel<u64>,
) -> Answer<()> {
    let link = app.link.get().await.ok_or_else(|| Failure::new("LOST"))?;
    let file = with_files(&handle, move |files| files.open(&place.file))
        .await
        .map_err(unreadable)?;
    let piece = Piece {
        file,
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
pub async fn get(
    handle: AppHandle,
    app: State<'_, App>,
    lane: String,
    place: Place,
    moved: Channel<u64>,
) -> Answer<()> {
    let link = app.link.get().await.ok_or_else(|| Failure::new("LOST"))?;
    let file = with_files(&handle, move |files| files.target(&place.file))
        .await
        .map_err(not_saved)?;
    let piece = Piece {
        file,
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
pub async fn finish(handle: AppHandle, target: String, size: u64) -> Answer<String> {
    with_files(&handle, move |files| files.finish(&target, size))
        .await
        .map_err(not_saved)
}

#[tauri::command]
pub async fn discard(handle: AppHandle, target: String) -> Answer<()> {
    with_files(&handle, move |files| files.discard(&target))
        .await
        .map_err(not_saved)
}

/// Forgets everything that another visit left, except what is still of use
#[tauri::command]
pub async fn clean(handle: AppHandle, keep: Vec<String>) -> Answer<()> {
    with_files(&handle, move |files| files.clean(&keep))
        .await
        .map_err(not_saved)
}

/// Shows where a download is or, in a phone, opens it
#[tauri::command]
pub async fn reveal(handle: AppHandle, target: String) -> Answer<()> {
    let place = handle.state::<App>().files.finished(&target).map_err(not_saved)?;

    system::reveal(&handle, place).await
}

/// How the transfers go, in the words of the page
#[derive(Clone, Deserialize, Serialize)]
pub struct Notice {
    title: String,
    text: String,
    /// From 0 to 100. Without it, everything has ended
    percent: Option<u8>,
}

/// Phones stop what is not seen, except if it says what it is doing. Nothing takes the notice away
#[tauri::command]
pub async fn background(handle: AppHandle, notice: Option<Notice>) {
    system::background(&handle, notice).await;
}

/// The user can choose another one than the one of the device, and the bars of a phone are around the page
#[tauri::command]
pub async fn theme(handle: AppHandle, dark: bool) {
    system::theme(&handle, dark).await;
}

/// The page has the buttons of the window, and moves it: the ones of the system are not needed
#[tauri::command]
pub fn frame(window: WebviewWindow) {
    system::frame(&window);
}
