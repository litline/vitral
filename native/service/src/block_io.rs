use std::time::Duration;

use reqwest::{Client, Method, RequestBuilder, Response, header::RANGE};
use serde::Deserialize;
use serde_json::json;

use vitral_protocol::ErrorCode;

use crate::log::{failed, log};

/// What this service needs of Block IO, which keeps the bytes
pub struct BlockIo {
    url: String,
    token: Option<String>,
    client: Client,
}

#[derive(Deserialize)]
pub struct Blob {
    pub id: String,
    pub size: u64,
}

#[derive(Default, Deserialize)]
struct Failure {
    #[serde(default)]
    code: String,
}

/// When it has too many transfers it asks to wait a second
const RETRIES: usize = 5;

impl BlockIo {
    pub fn new(url: &str, token: Option<String>) -> Self {
        let client = Client::builder()
            .timeout(Duration::from_secs(120))
            .build()
            .expect("it has nothing that can fail");

        Self {
            url: url.trim_end_matches('/').to_owned(),
            token,
            client,
        }
    }

    /// `metadata` only takes ASCII
    pub async fn upload(&self, data: Vec<u8>, metadata: &str) -> Result<Blob, ErrorCode> {
        let data = reqwest::Body::from(data);
        let request = self
            .request(Method::POST, "/blobs")
            .header("x-blob-metadata", metadata)
            .body(data);

        self.call(request)
            .await?
            .json()
            .await
            .map_err(|error| failed("Block IO answered something else", &error))
    }

    /// Whoever reads it has to count: it can end before
    pub async fn read(&self, id: &str, offset: u64, length: u64) -> Result<Response, ErrorCode> {
        let range = format!("bytes={offset}-{}", offset + length - 1);

        self.call(self.request(Method::GET, &format!("/blobs/{id}")).header(RANGE, range))
            .await
    }

    pub async fn delete(&self, id: &str) {
        // If it can not be done now, the cleaning of the API does it
        let _ = self.call(self.request(Method::DELETE, &format!("/blobs/{id}"))).await;
    }

    fn request(&self, method: Method, path: &str) -> RequestBuilder {
        let request = self.client.request(method, format!("{}{path}", self.url));

        match &self.token {
            Some(token) => request.bearer_auth(token),
            None => request,
        }
    }

    async fn call(&self, request: RequestBuilder) -> Result<Response, ErrorCode> {
        for attempt in 0.. {
            let again = request.try_clone().ok_or(ErrorCode::Unavailable)?;
            let response = again
                .send()
                .await
                .map_err(|error| failed("Block IO does not answer", &error))?;

            if response.status().is_success() {
                return Ok(response);
            }

            let Failure { code } = response.json().await.unwrap_or_default();

            match code.as_str() {
                "TOO_MANY_TRANSFERS" if attempt < RETRIES => tokio::time::sleep(Duration::from_secs(1)).await,
                "NO_SPACE" => return Err(ErrorCode::NoSpace),
                "NOT_FOUND" => return Err(ErrorCode::NotFound),
                _ => {
                    log("warn", "Block IO said no", json!({ "code": code }));
                    break;
                }
            }
        }

        Err(ErrorCode::Unavailable)
    }
}
