//! The app and the service, for real, in this computer. Only Block IO and the API are pretended

use std::collections::HashMap;
use std::fs::OpenOptions;
use std::path::Path;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};

use axum::body::Bytes;
use axum::extract::{Path as Param, State};
use axum::http::{HeaderMap, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::routing::{delete, get, post, put};
use axum::{Json, Router};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};

use vitral_client::{Client, ClientError, ErrorCode, Link, Node, Patch, Piece};
use vitral_protocol::{Grant, sign_grant};
use vitral_service::{Api, BlockIo, Options, Service};

const SECRET: &str = "a secret that is long enough, or more";
const FAR: u64 = 4_102_444_800;
const PART: u64 = 1 << 20;

#[derive(Default)]
struct World {
    blobs: Mutex<HashMap<String, Vec<u8>>>,
    parts: Mutex<Vec<Value>>,
    node: Mutex<Option<Value>>,
    /// Status of the API, and whether it needs the part
    api: Mutex<(u16, bool)>,
    /// Code of Block IO
    broken: Mutex<Option<&'static str>>,
}

type Shared = State<Arc<World>>;

fn problem(world: &World) -> Option<Response> {
    let code = (*world.broken.lock().unwrap())?;

    Some((StatusCode::INTERNAL_SERVER_ERROR, Json(json!({ "code": code }))).into_response())
}

async fn upload(State(world): Shared, headers: HeaderMap, body: Bytes) -> Response {
    if let Some(answer) = problem(&world) {
        return answer;
    }

    assert_eq!(headers["authorization"], "Bearer token");
    assert!(
        headers["x-blob-metadata"]
            .to_str()
            .unwrap()
            .contains(r#""app":"vitral""#)
    );

    let mut blobs = world.blobs.lock().unwrap();
    let id = format!("{:032x}", blobs.len() + 1);
    blobs.insert(id.clone(), body.to_vec());

    Json(json!({ "id": id, "size": body.len() })).into_response()
}

async fn read(State(world): Shared, Param(id): Param<String>, headers: HeaderMap) -> Response {
    if let Some(answer) = problem(&world) {
        return answer;
    }

    let blobs = world.blobs.lock().unwrap();
    let range = headers["range"]
        .to_str()
        .unwrap()
        .trim_start_matches("bytes=")
        .split_once('-')
        .unwrap();
    let [from, to] = [range.0, range.1].map(|text| text.parse::<usize>().unwrap());

    match blobs.get(&id) {
        Some(blob) => (
            StatusCode::PARTIAL_CONTENT,
            blob[from..=to.min(blob.len() - 1)].to_vec(),
        )
            .into_response(),
        None => (StatusCode::NOT_FOUND, Json(json!({ "code": "NOT_FOUND" }))).into_response(),
    }
}

struct Scene {
    world: Arc<World>,
    node: Node,
    client: Client,
    folder: tempfile::TempDir,
}

impl Scene {
    async fn new() -> Self {
        let world = Arc::new(World {
            api: Mutex::new((200, true)),
            ..World::default()
        });
        let router = Router::new()
            .route("/blobs", post(upload).layer(axum::extract::DefaultBodyLimit::disable()))
            .route("/blobs/{id}", get(read))
            .route(
                "/blobs/{id}",
                delete(async |State(world): Shared, Param(id): Param<String>| {
                    world.blobs.lock().unwrap().remove(&id);
                    StatusCode::NO_CONTENT
                }),
            )
            .route(
                "/node",
                put(
                    async |State(world): Shared, headers: HeaderMap, Json(node): Json<Value>| {
                        assert_eq!(headers["authorization"], format!("Bearer {SECRET}"));
                        *world.node.lock().unwrap() = Some(node);
                        StatusCode::NO_CONTENT
                    },
                ),
            )
            .route(
                "/uploads/{id}/parts",
                post(async |State(world): Shared, Json(part): Json<Value>| {
                    let (status, needed) = *world.api.lock().unwrap();
                    world.parts.lock().unwrap().push(part);
                    (StatusCode::from_u16(status).unwrap(), Json(json!({ "needed": needed })))
                }),
            )
            .with_state(world.clone());
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let url = format!("http://{}", listener.local_addr().unwrap());

        tokio::spawn(async move { axum::serve(listener, router).await });

        let service = Service::start(Options {
            secret: SECRET.into(),
            // Nobody answers there: the tests do not depend on anybody
            relays: vec!["https://relay.invalid".into()],
            api: Api::new(&url, SECRET),
            block_io: BlockIo::new(&url, Some("token".into())),
        });
        let service = Arc::new(service.await.unwrap());

        service.announce().await.unwrap();
        let node = serde_json::from_value(world.node.lock().unwrap().clone().unwrap()).unwrap();
        tokio::spawn(async move { service.serve().await });

        Self {
            world,
            node,
            client: Client::default(),
            folder: tempfile::tempdir().unwrap(),
        }
    }

    fn ticket(&self, user: &str) -> String {
        sign_grant(
            &Grant::Connect {
                user: user.into(),
                endpoint: self.client.id(),
                exp: FAR,
            },
            SECRET,
        )
    }

    async fn link(&self) -> Link {
        self.client.connect(&self.node, self.ticket("ada")).await.unwrap()
    }

    fn file(&self, name: &str, data: &[u8]) -> std::path::PathBuf {
        let path = self.folder.path().join(name);
        std::fs::write(&path, data).unwrap();

        path
    }
}

fn upload_token(user: &str, size: u64) -> String {
    let user = user.into();

    sign_grant(
        &Grant::Upload {
            user,
            size,
            part_size: PART,
            exp: FAR,
            upload: "one".into(),
        },
        SECRET,
    )
}

fn download_token(user: &str, size: u64, blob: &str) -> String {
    let user = user.into();

    sign_grant(
        &Grant::Download {
            user,
            size,
            part_size: PART,
            exp: FAR,
            blob: blob.into(),
        },
        SECRET,
    )
}

fn piece(path: &Path, size: u64, part: u64) -> Piece {
    Piece {
        file: OpenOptions::new().read(true).write(true).open(path).unwrap(),
        offset: part * PART,
        length: vitral_protocol::part_length(size, PART, part),
    }
}

fn some_bytes(size: u64) -> Vec<u8> {
    (0..size).map(|index| (index * 31 % 251) as u8).collect()
}

#[tokio::test(flavor = "multi_thread")]
async fn a_file_goes_and_comes_back() {
    let scene = Scene::new().await;
    let size = 2 * PART + 12_345;
    let data = some_bytes(size);
    let origin = scene.file("origin", &data);
    let link = scene.link().await;
    let moved = AtomicU64::new(0);
    let count = |bytes| void(moved.fetch_add(bytes, Ordering::Relaxed));
    // Across two parts
    let patches = [Patch {
        offset: PART - 10,
        bytes: vec![0; 20],
    }];

    assert!(link.is_direct());
    assert!(link.round_trip().is_some());

    let sending = [0, 1, 2].map(|part| {
        link.put(
            upload_token("ada", size),
            part,
            piece(&origin, size, part),
            &patches,
            count,
        )
    });
    for result in futures(sending).await {
        result.unwrap();
    }
    assert_eq!(moved.swap(0, Ordering::Relaxed), size);

    let mut expected = data;
    expected[(PART - 10) as usize..(PART + 10) as usize].fill(0);

    let mut parts = scene.world.parts.lock().unwrap().clone();
    parts.sort_by_key(|part| part["number"].as_u64());
    let joined: Vec<u8> = {
        let blobs = scene.world.blobs.lock().unwrap();
        parts
            .iter()
            .flat_map(|part| blobs[part["blob"].as_str().unwrap()].clone())
            .collect()
    };
    assert!(joined == expected);
    let hash: String = Sha256::digest(&expected[..PART as usize])
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect();
    assert_eq!(parts[0]["sha256"], hash);

    scene.world.blobs.lock().unwrap().insert("whole".into(), joined);
    let target = scene.file("target", b"");

    let coming = [2, 0, 1].map(|part| {
        link.get(
            download_token("ada", size, "whole"),
            part,
            piece(&target, size, part),
            count,
        )
    });
    for result in futures(coming).await {
        result.unwrap();
    }
    assert!(std::fs::read(&target).unwrap() == expected);
    assert_eq!(moved.into_inner(), size);
    link.close();
}

fn void<T>(_: T) {}

async fn futures<F: Future, const N: usize>(all: [F; N]) -> Vec<F::Output> {
    let mut all = all.map(Box::pin);
    let mut done: [Option<F::Output>; N] = std::array::from_fn(|_| None);

    std::future::poll_fn(|context| {
        for (future, result) in all.iter_mut().zip(&mut done).filter(|(_, result)| result.is_none()) {
            if let std::task::Poll::Ready(value) = future.as_mut().poll(context) {
                *result = Some(value);
            }
        }

        if done.iter().all(Option::is_some) {
            std::task::Poll::Ready(())
        } else {
            std::task::Poll::Pending
        }
    })
    .await;

    done.into_iter().flatten().collect()
}

fn code(result: Result<(), ClientError>) -> ErrorCode {
    match result {
        Err(ClientError::Refused(code)) => code,
        other => panic!("{other:?}"),
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn only_what_the_api_signs() {
    let scene = Scene::new().await;
    let refused = |ticket: String| async {
        scene
            .client
            .connect(&scene.node, ticket)
            .await
            .err()
            .map(|error| error.to_string())
    };

    assert_eq!(refused("nothing".into()).await.as_deref(), Some("Forbidden"));
    let stolen = Grant::Connect {
        user: "ada".into(),
        endpoint: "another".into(),
        exp: FAR,
    };
    assert_eq!(refused(sign_grant(&stolen, SECRET)).await.as_deref(), Some("Forbidden"));
    // A permission for something else
    assert_eq!(refused(upload_token("ada", 1)).await.as_deref(), Some("Forbidden"));

    let link = scene.link().await;
    let path = scene.file("file", &some_bytes(PART));
    let none = |_| {};

    assert_eq!(
        code(link.get("no".into(), 0, piece(&path, 1, 0), none).await),
        ErrorCode::Forbidden
    );
    assert_eq!(
        code(
            link.get(download_token("eve", 1, "a"), 0, piece(&path, 1, 0), none)
                .await
        ),
        ErrorCode::Forbidden
    );
    assert_eq!(
        code(link.get(upload_token("ada", 1), 0, piece(&path, 1, 0), none).await),
        ErrorCode::Forbidden
    );
    assert_eq!(
        code(
            link.get(download_token("ada", 1, "a"), 1, piece(&path, 1, 0), none)
                .await
        ),
        ErrorCode::BadRequest
    );
    assert_eq!(
        code(
            link.get(download_token("ada", 1, "a"), 0, piece(&path, 1, 0), none)
                .await
        ),
        ErrorCode::NotFound
    );
    // It is refused while it is still being sent
    assert_eq!(
        code(
            link.put(upload_token("eve", PART), 0, piece(&path, PART, 0), &[], none)
                .await
        ),
        ErrorCode::Forbidden
    );
    assert!(scene.world.blobs.lock().unwrap().is_empty());
}

#[tokio::test(flavor = "multi_thread")]
async fn a_part_is_only_good_when_it_is_noted() {
    let scene = Scene::new().await;
    let link = scene.link().await;
    let path = scene.file("file", &some_bytes(10));
    let send = async || {
        link.put(upload_token("ada", 10), 0, piece(&path, 10, 0), &[], |_| {})
            .await
    };

    *scene.world.broken.lock().unwrap() = Some("NO_SPACE");
    assert_eq!(code(send().await), ErrorCode::NoSpace);
    *scene.world.broken.lock().unwrap() = None;

    // The API can not note it
    *scene.world.api.lock().unwrap() = (500, true);
    assert_eq!(code(send().await), ErrorCode::Unavailable);
    scene.world.blobs.lock().unwrap().clear();

    // It was cancelled
    *scene.world.api.lock().unwrap() = (404, true);
    assert_eq!(code(send().await), ErrorCode::NotFound);
    assert!(scene.world.blobs.lock().unwrap().is_empty());

    // It already had it
    *scene.world.api.lock().unwrap() = (200, false);
    send().await.unwrap();
    assert!(scene.world.blobs.lock().unwrap().is_empty());

    // Block IO gives less than what there should be: it is never taken as good
    scene.world.blobs.lock().unwrap().insert("short".into(), vec![1; 5]);
    let less = link
        .get(download_token("ada", 10, "short"), 0, piece(&path, 10, 0), |_| {})
        .await;
    assert_eq!(code(less), ErrorCode::Unavailable);

    // The file is not the one it was
    let short = link
        .put(upload_token("ada", 20), 0, piece(&path, 20, 0), &[], |_| {})
        .await;
    assert!(matches!(short, Err(ClientError::Unreadable(_))));
}

#[tokio::test(flavor = "multi_thread")]
async fn nobody_takes_all_the_room() {
    let scene = Scene::new().await;
    let mut links = vec![];

    for _ in 0..10 {
        links.push(scene.link().await);
    }

    let one_more = scene.client.connect(&scene.node, scene.ticket("ada")).await;
    assert!(matches!(one_more, Err(ClientError::Refused(ErrorCode::Unavailable))));
    // Someone else still fits
    scene.client.connect(&scene.node, scene.ticket("eve")).await.unwrap();

    links.pop().unwrap().close();
    for _ in 0..50 {
        if scene.client.connect(&scene.node, scene.ticket("ada")).await.is_ok() {
            return;
        }
        tokio::time::sleep(std::time::Duration::from_millis(50)).await;
    }
    panic!("The room was not given back");
}
