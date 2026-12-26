use std::env::var;
use std::time::Duration;

use tokio::signal::unix::{SignalKind, signal};

use vitral_service::{Api, BlockIo, Options, Service, log};

/// The API forgets it when it does not hear from it for a while
const ANNOUNCE: Duration = Duration::from_secs(10);

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error + Send + Sync>> {
    let or = |name: &str, default: &str| {
        var(name)
            .ok()
            .filter(|value| !value.is_empty())
            .unwrap_or(default.into())
    };
    let secret = or("TRANSFER_SECRET", "");
    let api = or("API_URL", "http://localhost:4301");
    // Written every time the API is there. Kubernetes looks at how old it is
    let alive = var("ALIVE_FILE").ok();
    let relays: Vec<String> = or("RELAY_URLS", "")
        .split(',')
        .map(|url| url.trim().to_owned())
        .filter(|url| !url.is_empty())
        .collect();

    if secret.len() < 32 {
        return Err("TRANSFER_SECRET needs 32 characters or more".into());
    }

    let service = Service::start(Options {
        api: Api::new(&api, &secret),
        block_io: BlockIo::new(&or("BLOCK_IO_URL", "http://localhost:8080"), var("BLOCK_IO_TOKEN").ok()),
        secret,
        relays,
    })
    .await?;
    let announcing = async {
        let mut connected = false;
        let mut every = tokio::time::interval(ANNOUNCE);

        loop {
            every.tick().await;
            let result = service.announce().await;

            if result.is_ok() != connected {
                connected = result.is_ok();

                match &result {
                    Ok(()) => log("info", "Connected with the API", serde_json::json!({})),
                    Err(error) => log(
                        "warn",
                        "The API is lost",
                        serde_json::json!({ "error": error.to_string() }),
                    ),
                }
            }

            if let Some(file) = alive.as_ref().filter(|_| connected) {
                let _ = std::fs::write(file, "");
            }
        }
    };
    let mut stop = signal(SignalKind::terminate())?;

    log(
        "info",
        "Transfer service of the app started",
        serde_json::json!({ "relay": service.node().relay }),
    );

    tokio::select! {
        () = service.serve() => {}
        () = announcing => {}
        _ = stop.recv() => {}
        _ = tokio::signal::ctrl_c() => {}
    }

    service.close().await;

    Ok(())
}
