use std::io;
use std::time::Duration;

use data_encoding::{BASE64, BASE64URL_NOPAD};
use ring::digest::{SHA256, digest};
use ring::rand::{SecureRandom, SystemRandom};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};
use tokio::task::JoinSet;

/// With passwords to look for, or an account to create
const PATIENCE: Duration = Duration::from_secs(15 * 60);
const READING: Duration = Duration::from_secs(5);
/// Longer than any request that a browser makes here
const LONGEST: usize = 16 << 10;
/// What the browser shows at the end. All in one: there is nobody here to ask for the rest
const PAGE: &str = include_str!("entered.html");

/// What the app keeps while the browser logs in: what comes back is of no use without it
/// (`src/server/auth/services/app-login.service.ts`)
#[derive(Clone)]
pub struct Secret(String);

impl Secret {
    pub fn new() -> io::Result<Self> {
        let mut secret = [0; 32];

        SystemRandom::new()
            .fill(&mut secret)
            .map_err(|_| io::Error::other("there is nothing random"))?;

        Ok(Self(BASE64URL_NOPAD.encode(&secret)))
    }

    pub fn verifier(&self) -> &str {
        &self.0
    }

    /// What the page of the login needs to come back here: `app` says how
    pub fn query(&self, app: &str) -> String {
        let challenge = BASE64URL_NOPAD.encode(digest(&SHA256, self.0.as_bytes()).as_ref());

        format!("app={app}&challenge={challenge}")
    }

    /// Codes come from outside, and end inside of a script
    pub fn is_code(text: &str) -> bool {
        text.len() == 43
            && text
                .chars()
                .all(|char| char.is_ascii_alphanumeric() || "-_".contains(char))
    }
}

/// Logging in happens in the browser of the user, not here: it has the passwords, the passkeys and maybe the session.
/// It gives back a code to a port that only this device reaches
pub struct Login {
    listener: TcpListener,
    font: &'static [u8],
    pub secret: Secret,
}

impl Login {
    /// The font is the one of the app, in woff2
    pub async fn new(font: &'static [u8]) -> io::Result<Self> {
        Ok(Self {
            listener: TcpListener::bind(("127.0.0.1", 0)).await?,
            font,
            secret: Secret::new()?,
        })
    }

    pub fn query(&self) -> io::Result<String> {
        Ok(self.secret.query(&self.listener.local_addr()?.port().to_string()))
    }

    /// Nothing when the user leaves it for another moment
    pub async fn code(&self) -> Option<String> {
        // All at once: browsers open connections in advance, and say nothing in them
        let mut attending = JoinSet::new();

        tokio::time::timeout(PATIENCE, async {
            loop {
                tokio::select! {
                    Ok((stream, _)) = self.listener.accept() => {
                        attending.spawn(tokio::time::timeout(READING, attend(stream, self.font)));
                    }
                    Some(Ok(Ok(Some(code)))) = attending.join_next() => return code,
                    // The system has no room for another connection
                    else => tokio::time::sleep(Duration::from_millis(100)).await,
                }
            }
        })
        .await
        .ok()
    }
}

/// Browsers also ask for other things, like the icon
async fn attend(mut stream: TcpStream, font: &[u8]) -> Option<String> {
    let mut request = Vec::new();

    while !request.windows(4).any(|end| end == b"\r\n\r\n") {
        if request.len() > LONGEST || stream.read_buf(&mut request).await.ok()? == 0 {
            return None;
        }
    }

    let request = String::from_utf8_lossy(&request);
    let code = read_code(&request);
    let (status, body) = match &code {
        Some(_) => ("200 OK", page(&request, font)),
        None => ("404 Not Found", String::new()),
    };
    let answer = format!(
        "HTTP/1.1 {status}\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\n\
         Cache-Control: no-store\r\nReferrer-Policy: no-referrer\r\nConnection: close\r\n\r\n{body}",
        body.len()
    );

    let _ = stream.write_all(answer.as_bytes()).await;
    let _ = stream.shutdown().await;

    code
}

fn read_code(request: &str) -> Option<String> {
    let code = request.strip_prefix("GET /?code=")?.split(' ').next()?;

    Secret::is_code(code).then(|| code.to_owned())
}

fn page(request: &str, font: &[u8]) -> String {
    let spanish = request
        .lines()
        .find_map(|line| {
            line.to_ascii_lowercase()
                .strip_prefix("accept-language:")
                .map(str::to_owned)
        })
        .is_some_and(|languages| languages.trim_start().starts_with("es"));
    let (language, title, text) = if spanish {
        (
            "es",
            "Ya estás dentro",
            "Vuelve a la ventana de Vitral. Puedes cerrar esta pestaña.",
        )
    } else {
        (
            "en",
            "You are in",
            "Go back to the window of Vitral. You can close this tab.",
        )
    };

    PAGE.replace("{language}", language)
        .replace("{title}", title)
        .replace("{text}", text)
        .replace("{font}", &BASE64.encode(font))
}

#[cfg(test)]
mod tests {
    use super::*;

    async fn ask(login: &Login, path: &str) -> String {
        let mut stream = TcpStream::connect(login.listener.local_addr().unwrap()).await.unwrap();
        let mut answer = String::new();

        stream
            .write_all(format!("GET {path} HTTP/1.1\r\nHost: 127.0.0.1\r\nAccept-Language: es-ES\r\n\r\n").as_bytes())
            .await
            .unwrap();
        stream.read_to_string(&mut answer).await.unwrap();

        answer
    }

    #[tokio::test]
    async fn waits_for_the_code_of_the_browser() {
        let login = Login::new(b"font").await.unwrap();
        let sent = "a-_4".repeat(11)[..43].to_owned();
        let _silent = TcpStream::connect(login.listener.local_addr().unwrap()).await.unwrap();
        let browser = async {
            for other in ["/favicon.ico", "/?code=<script>", "/?code="] {
                assert!(ask(&login, other).await.starts_with("HTTP/1.1 404"));
            }
            ask(&login, &format!("/?code={sent}")).await
        };
        let (code, page) = tokio::join!(login.code(), browser);

        assert_eq!(code.unwrap(), sent);
        assert!(page.contains("<html lang=\"es\">"));
        assert!(page.contains("<h1>Ya estás dentro</h1>"));
        assert!(page.contains("base64,Zm9udA=="));
        assert!(page.trim_end().ends_with("</html>"));
    }

    #[tokio::test]
    async fn tells_the_server_only_the_digest_of_its_secret() {
        let login = Login::new(b"font").await.unwrap();
        let query = login.query().unwrap();
        let (_, challenge) = query.split_once("&challenge=").unwrap();

        assert_eq!(challenge.len(), 43);
        assert!(!query.contains(login.secret.verifier()));
        assert_ne!(login.secret.verifier(), Secret::new().unwrap().verifier());
    }
}
