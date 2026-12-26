use std::sync::Arc;
use std::time::Duration;

use iroh::endpoint::{Connection, RecvStream, SendStream};
use ring::digest::{Context, SHA256};
use serde_json::json;
use tokio::io::AsyncReadExt;
use tokio::sync::Mutex;

use vitral_protocol::{
    Answer, ErrorCode, Grant, HASH, Request, oldest_first, part_count, part_length, read_grant, read_message,
    write_message,
};

use crate::api::StoredPart;
use crate::log::{failed, log};
use crate::{Seat, Shared};

/// Saying who it is takes a round trip
const ARRIVING: Duration = Duration::from_secs(10);
/// Without a single byte moving, whoever was there has left
const SILENCE: Duration = Duration::from_secs(30);

/// Longest part that is accepted, whatever the token says: it has to fit in memory
const LONGEST_PART: u64 = 64 << 20;

/// One device. First it says who it is, and then every stream is a part
pub async fn serve(connection: Connection, shared: Arc<Shared>) {
    let Ok(Some((user, _seat))) = tokio::time::timeout(ARRIVING, arrive(&connection, &shared)).await else {
        // The answer that says why may be still on its way
        let _ = tokio::time::timeout(Duration::from_secs(1), connection.closed()).await;
        connection.close(1u32.into(), b"refused");
        return;
    };

    let turn = Arc::<Mutex<()>>::default();

    while let Ok((send, receive)) = connection.accept_bi().await {
        tokio::spawn(part(send, receive, user.clone(), shared.clone(), turn.clone()));
    }
}

async fn arrive(connection: &Connection, shared: &Arc<Shared>) -> Option<(String, Seat)> {
    let (mut send, mut receive) = connection.accept_bi().await.ok()?;
    let request = read_message::<Request>(&mut receive).await;
    let found = match request {
        Ok(Request::Hello { ticket }) => match read_grant(&ticket, &shared.secret) {
            // The ticket of someone else is of no use in another device
            Some(Grant::Connect { user, endpoint, .. }) if endpoint == connection.remote_id().to_string() => {
                Seat::take(shared, &user)
                    .map(|seat| (user, seat))
                    .ok_or(ErrorCode::Unavailable)
            }
            _ => Err(ErrorCode::Forbidden),
        },
        _ => Err(ErrorCode::BadRequest),
    };

    answer(&mut send, found.as_ref().map(|_| ()).map_err(|code| *code)).await;

    found.ok()
}

async fn part(mut send: SendStream, mut receive: RecvStream, user: String, shared: Arc<Shared>, turn: Arc<Mutex<()>>) {
    match read_message::<Request>(&mut receive).await {
        Ok(Request::Get { token, part }) => {
            // One by one, as the app does when it sends them (`Link::put`)
            let _turn = turn.lock().await;

            give(send, token, part, &user, &shared).await;
        }
        Ok(Request::Put { token, part }) => {
            let result = take(&mut receive, token, part, &user, &shared).await;

            // What was on its way is of no use anymore
            let _ = receive.stop(0u32.into());
            answer(&mut send, result).await;
        }
        _ => answer(&mut send, Err(ErrorCode::BadRequest)).await,
    }
}

async fn answer(send: &mut SendStream, result: Result<(), ErrorCode>) {
    let answer = result.map_or_else(|code| Answer::Error { code }, |()| Answer::Ok);

    // If it has left, nobody is there to know it
    if write_message(send, &answer).await.is_ok() {
        let _ = send.finish();
    }
}

fn check(size: u64, part_size: u64, part: u64) -> Result<u64, ErrorCode> {
    let length = part_length(size, part_size, part);

    if part < part_count(size, part_size) && length <= LONGEST_PART {
        Ok(length)
    } else {
        Err(ErrorCode::BadRequest)
    }
}

async fn give(mut send: SendStream, token: String, part: u64, user: &str, shared: &Shared) {
    let opened = async {
        let Some(Grant::Download {
            user: owner,
            size,
            part_size,
            blob,
            ..
        }) = read_grant(&token, &shared.secret)
        else {
            return Err(ErrorCode::Forbidden);
        };

        if owner != user {
            return Err(ErrorCode::Forbidden);
        }

        let length = check(size, part_size, part)?;

        shared
            .block_io
            .read(&blob, part * part_size, length)
            .await
            .map(|response| (response, length))
    };

    let (mut response, mut left) = match opened.await {
        Ok(opened) => opened,
        Err(code) => return answer(&mut send, Err(code)).await,
    };

    oldest_first(&send);

    if write_message(&mut send, &Answer::Ok).await.is_err() {
        return;
    }

    let mut hash = Context::new(&SHA256);

    loop {
        match response.chunk().await {
            Ok(Some(chunk)) => {
                let length = chunk.len() as u64;

                hash.update(&chunk);

                if length > left || !matches!(tokio::time::timeout(SILENCE, send.write_chunk(chunk)).await, Ok(Ok(())))
                {
                    let _ = send.reset(0u32.into());
                    return;
                }

                left -= length;
            }
            Ok(None) if left == 0 => break,
            ended => {
                let error = ended.err().map(|error| error.to_string());

                log("warn", "Block IO gave less than what it has", json!({ "error": error }));
                // Halfway there is no other way to say it
                let _ = send.reset(0u32.into());
                return;
            }
        }
    }

    if send.write_all(hash.finish().as_ref()).await.is_ok() {
        let _ = send.finish();
    }
}

async fn take(
    receive: &mut RecvStream,
    token: String,
    part: u64,
    user: &str,
    shared: &Shared,
) -> Result<(), ErrorCode> {
    let Some(Grant::Upload {
        user: owner,
        size,
        part_size,
        upload,
        ..
    }) = read_grant(&token, &shared.secret)
    else {
        return Err(ErrorCode::Forbidden);
    };

    if owner != user {
        return Err(ErrorCode::Forbidden);
    }

    let length = check(size, part_size, part)?;
    let _room = shared.parts.acquire().await.map_err(|_| ErrorCode::Unavailable)?;
    let mut data = vec![0; length as usize];
    let mut received = 0;
    let mut hash = Context::new(&SHA256);

    while received < data.len() {
        match tokio::time::timeout(SILENCE, receive.read(&mut data[received..])).await {
            Ok(Ok(Some(count))) => {
                hash.update(&data[received..received + count]);
                received += count;
            }
            _ => return Err(ErrorCode::Unavailable),
        }
    }

    let mut expected = [0; HASH];

    match tokio::time::timeout(SILENCE, AsyncReadExt::read_exact(receive, &mut expected)).await {
        Ok(Ok(_)) => {}
        _ => return Err(ErrorCode::Unavailable),
    }

    let hash = hash.finish();

    if hash.as_ref() != expected {
        return Err(ErrorCode::Corrupt);
    }

    let metadata = serde_json::json!({ "app": "vitral", "kind": "part", "upload": upload, "part": part }).to_string();
    let blob = shared.block_io.upload(data, &metadata).await?;
    let sha256 = hash.as_ref().iter().map(|byte| format!("{byte:02x}")).collect();
    let stored = StoredPart {
        number: part,
        blob: &blob.id,
        size: blob.size,
        sha256,
    };

    // It may have been noted, and only the answer was lost. If not, the cleaning of the API deletes it
    let needed = shared
        .api
        .store(&upload, &stored)
        .await
        .map_err(|error| failed("The API did not take the part", &error))?;

    if needed != Some(true) {
        shared.block_io.delete(&blob.id).await;
    }

    needed.map(|_| ()).ok_or(ErrorCode::NotFound)
}
