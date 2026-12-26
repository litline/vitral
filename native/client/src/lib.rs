//! Moves parts between the files of this device and the transfer service of Vitral. It knows nothing of windows: other
//! programs can use it

mod disk;
mod files;
mod login;

use std::fs::File as OpenFile;
use std::str::FromStr;
use std::sync::Arc;
use std::time::{Duration, Instant};

use iroh::endpoint::Connection;
use iroh::{Endpoint, EndpointAddr, EndpointId, RelayUrl, SecretKey, TransportAddr};
use ring::digest::{Context, SHA256};
use thiserror::Error;
use tokio::fs::File;
use tokio::io::{AsyncReadExt, AsyncSeekExt, AsyncWriteExt, SeekFrom};
use tokio::sync::Mutex;

use vitral_protocol::{ALPN, Answer, CHUNK, HASH, Request, builder, oldest_first, read_message, write_message};

pub use disk::Disk;
pub use files::{Device, Files, Picked};
pub use login::{Login, Secret};
pub use vitral_protocol::{ErrorCode, Node};

const CONNECTING: Duration = Duration::from_secs(15);
/// They start talking through a relay, and find the way between them in a moment
const GOING_DIRECT: Duration = Duration::from_secs(6);

#[derive(Debug, Error)]
pub enum ClientError {
    /// The service said no to a part
    #[error("{0}")]
    Refused(#[from] ErrorCode),
    /// The connection is not there anymore. The part can go through another one
    #[error("Connection lost")]
    Lost,
    /// Neither directly nor through a relay
    #[error("No connection")]
    Blocked,
    /// The file of this device can not be read: it was moved or changed
    #[error("{0}")]
    Unreadable(std::io::Error),
    #[error("{0}")]
    NotSaved(std::io::Error),
}

/// Bytes that are written over the ones of the file before they leave: the location of a photo
#[derive(Clone, Debug)]
pub struct Patch {
    pub offset: u64,
    pub bytes: Vec<u8>,
}

/// A piece of a file: a part. Each one needs the file open for itself, because all of them move at the same time
#[derive(Debug)]
pub struct Piece {
    pub file: OpenFile,
    pub offset: u64,
    pub length: u64,
}

/// This device. It has an identity only while the program is open
pub struct Client {
    key: SecretKey,
    endpoint: Mutex<Option<(Vec<String>, Endpoint)>>,
}

impl Default for Client {
    fn default() -> Self {
        Self {
            key: SecretKey::generate(),
            endpoint: Mutex::default(),
        }
    }
}

impl Client {
    /// The API needs it to give the ticket
    pub fn id(&self) -> String {
        self.key.public().to_string()
    }

    pub async fn connect(&self, node: &Node, ticket: String) -> Result<Link, ClientError> {
        let endpoint = self.endpoint(&node.relays).await?;

        tokio::time::timeout(CONNECTING, Link::open(&endpoint, node, ticket))
            .await
            .map_err(|_| ClientError::Blocked)?
    }

    /// The device has gone from one network to another. In computers it is noticed without this
    pub async fn network_changed(&self) {
        let endpoint = self
            .endpoint
            .lock()
            .await
            .as_ref()
            .map(|(_, endpoint)| endpoint.clone());

        if let Some(endpoint) = endpoint {
            endpoint.network_change().await;
        }
    }

    pub async fn close(&self) {
        if let Some((_, endpoint)) = self.endpoint.lock().await.take() {
            endpoint.close().await;
        }
    }

    async fn endpoint(&self, relays: &[String]) -> Result<Endpoint, ClientError> {
        let mut kept = self.endpoint.lock().await;

        if let Some((_, endpoint)) = kept.as_ref().filter(|(used, _)| used == relays) {
            return Ok(endpoint.clone());
        }

        let urls: Vec<RelayUrl> = relays.iter().filter_map(|url| url.parse().ok()).collect();
        let endpoint = builder(&urls)
            .secret_key(self.key.clone())
            .bind()
            .await
            .map_err(|_| ClientError::Blocked)?;

        // Whoever administrates it has changed the relays
        if let Some((_, old)) = kept.replace((relays.to_vec(), endpoint.clone())) {
            old.close().await;
        }

        Ok(endpoint)
    }
}

/// A connection with the service. Any number of parts can go at the same time
#[derive(Clone)]
pub struct Link {
    connection: Connection,
    /// Of sending a part. What is not whole is lost if the network goes: with a slow one, it is better to end them one by
    /// one than all of them at the end. Meanwhile, Vitral saves the ones that have already gone
    turn: Arc<Mutex<()>>,
}

impl Link {
    async fn open(endpoint: &Endpoint, node: &Node, ticket: String) -> Result<Self, ClientError> {
        let id = EndpointId::from_str(&node.id).map_err(|_| ClientError::Blocked)?;
        let relay = node
            .relay
            .iter()
            .filter_map(|url| url.parse().ok())
            .map(TransportAddr::Relay);
        let addresses = node
            .addresses
            .iter()
            .filter_map(|address| address.parse().ok())
            .map(TransportAddr::Ip);
        let address = EndpointAddr::from_parts(id, relay.chain(addresses));
        let connection = endpoint
            .connect(address, ALPN)
            .await
            .map_err(|_| ClientError::Blocked)?;
        let link = Self {
            connection,
            turn: Arc::default(),
        };

        link.hello(ticket).await?;
        link.go_direct().await;

        Ok(link)
    }

    /// Whether the bytes go straight to the service, without a relay in the middle
    pub fn is_direct(&self) -> bool {
        self.connection
            .paths()
            .iter()
            .any(|path| path.is_selected() && path.is_ip())
    }

    pub fn is_alive(&self) -> bool {
        self.connection.close_reason().is_none()
    }

    pub fn round_trip(&self) -> Option<Duration> {
        self.connection
            .paths()
            .iter()
            .find(|path| path.is_selected())
            .map(|path| path.rtt())
    }

    pub fn close(&self) {
        self.connection.close(0u32.into(), b"done");
    }

    /// Writes a part in its place of the file, which has to exist. It is good only if this ends well
    pub async fn get(&self, token: String, part: u64, piece: Piece, on_bytes: impl Fn(u64)) -> Result<(), ClientError> {
        let (mut send, mut receive) = self.connection.open_bi().await.map_err(|_| ClientError::Lost)?;

        write_message(&mut send, &Request::Get { token, part })
            .await
            .map_err(|_| self.broken())?;
        let _ = send.finish();
        self.answer(&mut receive).await?;

        let mut file = File::from_std(piece.file);
        let mut hash = Context::new(&SHA256);
        let mut buffer = vec![0; CHUNK];
        let mut left = piece.length;

        file.seek(SeekFrom::Start(piece.offset))
            .await
            .map_err(ClientError::NotSaved)?;

        while left > 0 {
            let most = CHUNK.min(left as usize);
            let count = match receive.read(&mut buffer[..most]).await {
                Ok(Some(count)) => count,
                _ => return Err(self.broken()),
            };

            hash.update(&buffer[..count]);
            file.write_all(&buffer[..count]).await.map_err(ClientError::NotSaved)?;
            left -= count as u64;
            on_bytes(count as u64);
        }

        let mut expected = [0; HASH];

        receive.read_exact(&mut expected).await.map_err(|_| self.broken())?;
        file.flush().await.map_err(ClientError::NotSaved)?;

        if hash.finish().as_ref() == expected {
            // Before it is noted as done: after a power cut, what was noted has to be there
            file.sync_data().await.map_err(ClientError::NotSaved)
        } else {
            Err(ErrorCode::Corrupt.into())
        }
    }

    /// Sends a part of a file. It ends when the part is safe in Vitral
    pub async fn put(
        &self,
        token: String,
        part: u64,
        piece: Piece,
        patches: &[Patch],
        on_bytes: impl Fn(u64),
    ) -> Result<(), ClientError> {
        let mut file = File::from_std(piece.file);

        file.seek(SeekFrom::Start(piece.offset))
            .await
            .map_err(ClientError::Unreadable)?;

        let turn = self.turn.lock().await;
        let (mut send, mut receive) = self.connection.open_bi().await.map_err(|_| ClientError::Lost)?;
        let mut hash = Context::new(&SHA256);
        let mut buffer = vec![0; CHUNK];
        let mut sent = 0;

        oldest_first(&send);
        write_message(&mut send, &Request::Put { token, part })
            .await
            .map_err(|_| self.broken())?;

        while sent < piece.length {
            let most = CHUNK.min((piece.length - sent) as usize);
            let chunk = &mut buffer[..most];

            // It is shorter than when it was chosen
            file.read_exact(chunk).await.map_err(ClientError::Unreadable)?;
            apply(patches, piece.offset + sent, chunk);
            hash.update(&*chunk);

            // It was refused halfway: the answer says why
            if send.write_all(chunk).await.is_err() {
                self.answer(&mut receive).await?;

                return Err(self.broken());
            }

            sent += most as u64;
            on_bytes(most as u64);
        }

        if send.write_all(hash.finish().as_ref()).await.is_ok() {
            let _ = send.finish();
        }

        drop(turn);
        self.answer(&mut receive).await
    }

    async fn hello(&self, ticket: String) -> Result<(), ClientError> {
        let (mut send, mut receive) = self.connection.open_bi().await.map_err(|_| ClientError::Lost)?;

        write_message(&mut send, &Request::Hello { ticket })
            .await
            .map_err(|_| self.broken())?;
        let _ = send.finish();

        self.answer(&mut receive).await
    }

    /// The relays are slow, and of someone else: only if there is no other way
    async fn go_direct(&self) {
        let start = Instant::now();

        while !self.is_direct() && self.is_alive() && start.elapsed() < GOING_DIRECT {
            tokio::time::sleep(Duration::from_millis(50)).await;
        }
    }

    async fn answer(&self, receive: &mut iroh::endpoint::RecvStream) -> Result<(), ClientError> {
        match read_message(receive).await {
            Ok(Answer::Ok) => Ok(()),
            Ok(Answer::Error { code }) => Err(code.into()),
            Err(_) => Err(self.broken()),
        }
    }

    /// Only the part, or everything
    fn broken(&self) -> ClientError {
        if self.is_alive() {
            ErrorCode::Unavailable.into()
        } else {
            ClientError::Lost
        }
    }
}

/// Writes over the bytes that were read from `start` the patches that fall inside
fn apply(patches: &[Patch], start: u64, data: &mut [u8]) {
    let end = start + data.len() as u64;

    for Patch { offset, bytes } in patches {
        let from = start.max(*offset);
        let to = end.min(offset + bytes.len() as u64);

        if from < to {
            data[(from - start) as usize..(to - start) as usize]
                .copy_from_slice(&bytes[(from - offset) as usize..(to - offset) as usize]);
        }
    }
}

/// A `Link` that is opened once and shared, and again when it is lost
#[derive(Default)]
pub struct SharedLink(Mutex<Option<Arc<Link>>>);

impl SharedLink {
    pub async fn get(&self) -> Option<Arc<Link>> {
        self.0.lock().await.clone().filter(|link| link.is_alive())
    }

    /// Several ask for it at the same time, and only the first one opens it
    pub async fn open(&self, client: &Client, node: &Node, ticket: String) -> Result<Arc<Link>, ClientError> {
        let mut kept = self.0.lock().await;

        if let Some(link) = kept.as_ref().filter(|link| link.is_alive()) {
            return Ok(link.clone());
        }

        let link = Arc::new(client.connect(node, ticket).await?);
        *kept = Some(link.clone());

        Ok(link)
    }

    pub async fn close(&self) {
        if let Some(link) = self.0.lock().await.take() {
            link.close();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn patches_only_touch_their_bytes() {
        let patches = [Patch {
            offset: 3,
            bytes: vec![0; 4],
        }];
        let mut whole = *b"abcdefghij";
        let mut halves = whole;

        apply(&patches, 0, &mut whole);
        assert_eq!(&whole, b"abc\0\0\0\0hij");

        let (first, second) = halves.split_at_mut(5);
        apply(&patches, 0, first);
        apply(&patches, 5, second);
        assert_eq!(halves, whole);
        apply(&patches, 100, &mut whole);
        assert_eq!(halves, whole);
    }
}
