use std::time::Duration;

use reqwest::{Client, StatusCode};
use serde::{Deserialize, Serialize};

use vitral_protocol::Node;

/// The internal port of the API, which nobody else can reach
pub struct Api {
    url: String,
    secret: String,
    client: Client,
}

/// `IStoredPart`
#[derive(Serialize)]
pub struct StoredPart<'a> {
    pub number: u64,
    pub blob: &'a str,
    pub size: u64,
    pub sha256: String,
}

#[derive(Deserialize)]
struct StoredPartAnswer {
    needed: bool,
}

impl Api {
    pub fn new(url: &str, secret: &str) -> Self {
        let client = Client::builder()
            .timeout(Duration::from_secs(30))
            .build()
            .expect("it has nothing that can fail");

        Self {
            url: url.trim_end_matches('/').to_owned(),
            secret: secret.to_owned(),
            client,
        }
    }

    pub async fn announce(&self, node: &Node) -> Result<(), reqwest::Error> {
        self.client
            .put(format!("{}/node", self.url))
            .bearer_auth(&self.secret)
            .json(node)
            .send()
            .await?
            .error_for_status()?;

        Ok(())
    }

    /// `false`: it already had it. `None`: the upload does not exist anymore
    pub async fn store(&self, upload: &str, part: &StoredPart<'_>) -> Result<Option<bool>, reqwest::Error> {
        let url = format!("{}/uploads/{upload}/parts", self.url);
        let response = self
            .client
            .post(url)
            .bearer_auth(&self.secret)
            .json(part)
            .send()
            .await?;

        if response.status() == StatusCode::NOT_FOUND {
            return Ok(None);
        }

        Ok(Some(
            response.error_for_status()?.json::<StoredPartAnswer>().await?.needed,
        ))
    }
}
