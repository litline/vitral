//! What the app and the transfer service say to each other, through QUIC. It is the same as in the browsers
//! (`src/transfer/protocol`), with one stream for each part

mod endpoint;
mod grant;
mod message;

pub use endpoint::{ALPN, builder, oldest_first};
pub use grant::{Grant, read_grant, sign_grant};
pub use message::{Answer, ErrorCode, Node, Request, WireError, read_message, write_message};

/// Bytes that are read, sent and written at once
pub const CHUNK: usize = 256 * 1024;

/// Bytes of the SHA-256 that goes after every part
pub const HASH: usize = 32;

/// How many parts a file has
pub fn part_count(size: u64, part_size: u64) -> u64 {
    size.div_ceil(part_size.max(1))
}

/// Bytes of a part, by its number from 0. The last one is what is left
pub fn part_length(size: u64, part_size: u64, number: u64) -> u64 {
    size.saturating_sub(number.saturating_mul(part_size)).min(part_size)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_last_part_is_what_is_left() {
        assert_eq!(part_count(33, 16), 3);
        assert_eq!([0, 1, 2, 3].map(|number| part_length(33, 16, number)), [16, 16, 1, 0]);
        assert_eq!(part_count(0, 16), 0);
        assert_eq!(part_length(33, 16, u64::MAX), 0);
    }
}
