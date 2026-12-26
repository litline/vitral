use std::time::{SystemTime, UNIX_EPOCH};

use data_encoding::BASE64URL_NOPAD;
use hmac::{Hmac, Mac};
use serde::{Deserialize, Serialize};
use sha2::Sha256;

/// What the API lets do (`src/transfer/protocol/grant.type.ts`)
#[derive(Clone, Debug, Deserialize, PartialEq, Serialize)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum Grant {
    /// To connect, and only from the device that asked for it
    Connect { user: String, endpoint: String, exp: u64 },
    Download {
        user: String,
        size: u64,
        #[serde(rename = "partSize")]
        part_size: u64,
        exp: u64,
        blob: String,
    },
    Upload {
        user: String,
        size: u64,
        #[serde(rename = "partSize")]
        part_size: u64,
        exp: u64,
        upload: String,
    },
}

impl Grant {
    fn expires(&self) -> u64 {
        match self {
            Self::Connect { exp, .. } | Self::Download { exp, .. } | Self::Upload { exp, .. } => *exp,
        }
    }
}

fn mac(payload: &str, secret: &str) -> Hmac<Sha256> {
    let mut mac = Hmac::<Sha256>::new_from_slice(secret.as_bytes()).expect("any length is a good key");
    mac.update(payload.as_bytes());

    mac
}

/// The API does it. Here, only the tests
pub fn sign_grant(grant: &Grant, secret: &str) -> String {
    let payload = BASE64URL_NOPAD.encode(&serde_json::to_vec(grant).expect("it is only text and numbers"));
    let signature = BASE64URL_NOPAD.encode(&mac(&payload, secret).finalize().into_bytes());

    format!("{payload}.{signature}")
}

/// Nothing when it was not signed with the secret, or it is old
pub fn read_grant(token: &str, secret: &str) -> Option<Grant> {
    let (payload, signature) = token.split_once('.')?;
    let signature = BASE64URL_NOPAD.decode(signature.as_bytes()).ok()?;

    // It takes the same time wherever it is wrong
    mac(payload, secret).verify_slice(&signature).ok()?;

    let grant: Grant = serde_json::from_slice(&BASE64URL_NOPAD.decode(payload.as_bytes()).ok()?).ok()?;
    let now = SystemTime::now().duration_since(UNIX_EPOCH).ok()?.as_secs();

    (grant.expires() > now).then_some(grant)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Signed by `signGrant`, with an expiration in the year 2100. Both have to understand each other
    const FROM_THE_API: &str = include_str!("../../../mocks/files/grant.txt");

    #[test]
    fn reads_what_the_api_signs() {
        let grant = read_grant(FROM_THE_API.trim(), "secret");

        assert_eq!(
            grant,
            Some(Grant::Download {
                user: "ada".into(),
                size: 33,
                part_size: 16,
                exp: 4_102_444_800,
                blob: "a".repeat(32),
            })
        );
        assert_eq!(read_grant(FROM_THE_API.trim(), "another"), None);
    }

    #[test]
    fn refuses_what_is_old_or_changed() {
        let grant = |exp| Grant::Connect {
            user: "ada".into(),
            endpoint: "id".into(),
            exp,
        };
        let good = sign_grant(&grant(4_102_444_800), "secret");

        assert_eq!(read_grant(&good, "secret"), Some(grant(4_102_444_800)));
        assert_eq!(read_grant(&sign_grant(&grant(1), "secret"), "secret"), None);
        assert_eq!(read_grant(&good.replacen('e', "f", 1), "secret"), None);
        assert_eq!(read_grant("", "secret"), None);
        assert_eq!(read_grant("a.b", "secret"), None);
    }
}
