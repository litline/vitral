use iroh::endpoint::{RecvStream, SendStream};
use serde::{Deserialize, Serialize, de::DeserializeOwned};
use thiserror::Error;
use tokio::io::{AsyncReadExt, AsyncWriteExt};

/// They only have a token and some numbers
const LONGEST: usize = 16 * 1024;

/// The first thing in a stream
#[derive(Debug, Deserialize, Serialize)]
#[serde(tag = "type", rename_all = "lowercase")]
pub enum Request {
    /// The first stream of a connection: who it is
    Hello { ticket: String },
    /// Answered with `Ok`, the bytes and their SHA-256
    Get { token: String, part: u64 },
    /// Followed by the bytes and their SHA-256. Answered when they are safe
    Put { token: String, part: u64 },
}

#[derive(Debug, Deserialize, Serialize)]
#[serde(tag = "type", rename_all = "lowercase")]
pub enum Answer {
    Ok,
    Error { code: ErrorCode },
}

/// The same as in `messages.type.ts`
#[derive(Clone, Copy, Debug, Deserialize, Eq, Error, PartialEq, Serialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
#[error("{self:?}")]
pub enum ErrorCode {
    Forbidden,
    NotFound,
    Corrupt,
    BadRequest,
    NoSpace,
    Unavailable,
}

impl ErrorCode {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Forbidden => "FORBIDDEN",
            Self::NotFound => "NOT_FOUND",
            Self::Corrupt => "CORRUPT",
            Self::BadRequest => "BAD_REQUEST",
            Self::NoSpace => "NO_SPACE",
            Self::Unavailable => "UNAVAILABLE",
        }
    }
}

/// Where the service is
#[derive(Clone, Debug, Default, Deserialize, Eq, PartialEq, Serialize)]
pub struct Node {
    pub id: String,
    /// The one that puts both in contact
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub relay: Option<String>,
    pub addresses: Vec<String>,
    /// The ones to use. None: the public ones of iroh
    #[serde(default)]
    pub relays: Vec<String>,
}

#[derive(Debug, Error)]
pub enum WireError {
    #[error(transparent)]
    Io(#[from] std::io::Error),
    #[error("Not a message")]
    Format,
}

pub async fn write_message<T: Serialize>(stream: &mut SendStream, message: &T) -> Result<(), WireError> {
    let text = serde_json::to_vec(message).map_err(|_| WireError::Format)?;

    stream.write_u32(text.len() as u32).await?;
    AsyncWriteExt::write_all(stream, &text).await?;

    Ok(())
}

pub async fn read_message<T: DeserializeOwned>(stream: &mut RecvStream) -> Result<T, WireError> {
    let length = stream.read_u32().await? as usize;

    if length > LONGEST {
        return Err(WireError::Format);
    }

    let mut text = vec![0; length];
    AsyncReadExt::read_exact(stream, &mut text).await?;

    serde_json::from_slice(&text).map_err(|_| WireError::Format)
}
