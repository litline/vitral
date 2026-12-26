use std::error::Error;

use serde_json::{Value, json};

use vitral_protocol::ErrorCode;

/// Lines of JSON, like the rest of Vitral. Never the addresses: they say where people are
pub fn log(level: &str, message: &str, more: Value) {
    let mut line = json!({ "level": level, "message": message, "service": "vitral-quic" });

    line.as_object_mut()
        .unwrap()
        .extend(more.as_object().cloned().unwrap_or_default());
    println!("{line}");
}

/// Something behind does not work. Whoever is in front only knows that it can be tried again
pub fn failed(message: &str, error: &dyn Error) -> ErrorCode {
    let cause = error.source().map(ToString::to_string);

    log("warn", message, json!({ "error": error.to_string(), "cause": cause }));

    ErrorCode::Unavailable
}
