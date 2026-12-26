//! Transfer service for the app: moves parts between Block IO and the devices, through QUIC. It is the brother of the one
//! of the browsers (`src/transfer/service`): in the network of the node, without a database, and it only does what the API
//! signs

mod api;
mod block_io;
mod log;
mod session;

use std::collections::HashMap;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use iroh::endpoint::{Connection, Incoming};
use iroh::{Endpoint, RelayUrl, TransportAddr};
use tokio::sync::Semaphore;

use vitral_protocol::{ALPN, Node, builder};

pub use api::Api;
pub use block_io::BlockIo;
pub use log::log;

/// Of each person: several devices, and some that left without saying it
const MAX_PER_USER: usize = 10;
const MAX_CONNECTIONS: usize = 60;
/// Each one that arrives has to be in memory, 16 MiB, until it is known that it is good
const MAX_PARTS: usize = 24;
/// Without a relay it can still be reached from the same network
const WAITING_FOR_RELAY: Duration = Duration::from_secs(10);

pub struct Options {
    /// Shared with the API: what it signs
    pub secret: String,
    /// None: the public ones of iroh
    pub relays: Vec<String>,
    pub api: Api,
    pub block_io: BlockIo,
}

pub(crate) struct Shared {
    pub secret: String,
    pub api: Api,
    pub block_io: BlockIo,
    pub parts: Semaphore,
    users: Mutex<HashMap<String, usize>>,
}

pub struct Service {
    endpoint: Endpoint,
    relays: Vec<String>,
    shared: Arc<Shared>,
}

/// While it exists, the person has one connection more
pub(crate) struct Seat {
    user: String,
    shared: Arc<Shared>,
}

impl Seat {
    pub fn take(shared: &Arc<Shared>, user: &str) -> Option<Self> {
        let mut users = shared.users.lock().unwrap();

        if users.values().sum::<usize>() >= MAX_CONNECTIONS || users.get(user).is_some_and(|mine| *mine >= MAX_PER_USER)
        {
            return None;
        }

        *users.entry(user.to_owned()).or_default() += 1;

        Some(Self {
            user: user.to_owned(),
            shared: shared.clone(),
        })
    }
}

impl Drop for Seat {
    fn drop(&mut self) {
        let mut users = self.shared.users.lock().unwrap();

        if let Some(mine) = users.get_mut(&self.user) {
            *mine -= 1;

            if *mine == 0 {
                users.remove(&self.user);
            }
        }
    }
}

impl Service {
    pub async fn start(options: Options) -> Result<Self, Box<dyn std::error::Error + Send + Sync>> {
        let urls = options
            .relays
            .iter()
            .map(|url| url.parse())
            .collect::<Result<Vec<RelayUrl>, _>>()?;
        let endpoint = builder(&urls).alpns(vec![ALPN.to_vec()]).bind().await?;

        let _ = tokio::time::timeout(WAITING_FOR_RELAY, endpoint.online()).await;

        Ok(Self {
            endpoint,
            relays: options.relays,
            shared: Arc::new(Shared {
                secret: options.secret,
                api: options.api,
                block_io: options.block_io,
                parts: Semaphore::new(MAX_PARTS),
                users: Mutex::default(),
            }),
        })
    }

    /// Where it is now. It changes with the network
    pub fn node(&self) -> Node {
        let address = self.endpoint.addr();
        let mut node = Node {
            id: address.id.to_string(),
            relays: self.relays.clone(),
            ..Node::default()
        };

        for one in address.addrs {
            match one {
                TransportAddr::Relay(url) => node.relay = Some(url.to_string()),
                TransportAddr::Ip(ip) => node.addresses.push(ip.to_string()),
                _ => {}
            }
        }

        node
    }

    pub fn connections(&self) -> usize {
        self.shared.users.lock().unwrap().values().sum()
    }

    /// Tells the API where it is. While it does not, nobody arrives
    pub async fn announce(&self) -> Result<(), reqwest::Error> {
        self.shared.api.announce(&self.node()).await
    }

    /// Takes connections until it is closed
    pub async fn serve(&self) {
        while let Some(incoming) = self.endpoint.accept().await {
            tokio::spawn(receive(incoming, self.shared.clone()));
        }
    }

    pub async fn close(&self) {
        self.endpoint.close().await;
    }
}

async fn receive(incoming: Incoming, shared: Arc<Shared>) {
    // Whoever does not finish calling is not our problem
    if let Ok(connection) = incoming.await {
        let connection: Connection = connection;

        session::serve(connection, shared).await;
    }
}
