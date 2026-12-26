use std::sync::Arc;

use iroh::endpoint::{Builder, PortmapperConfig, QuicTransportConfig, SendStream, VarInt, presets};
use iroh::{RelayMap, RelayMode, RelayUrl};
use noq_proto::congestion::Bbr3Config;

pub const ALPN: &[u8] = b"vitral/parts/1";

/// Bytes that can be on their way: 1 Gbps with 250 ms, and a bit more
const WINDOW: u32 = 48 << 20;

/// Bytes that wait to go out. They count as sent, so with more, a slow network would say that it ends long before it does.
/// It is enough for 1 Gbps with 120 ms
const WAITING: u64 = 16 << 20;

/// How both sides connect. Without relays, the public ones of iroh.
///
/// - The addresses are not published anywhere: the API gives them to whoever is logged in.
/// - It does not ask the router to open ports (UPnP): it was decided that there is none.
/// - BBR: with the usual one (Cubic), any packet that is lost stops it (docs/diseno.md, section 5).
pub fn builder(relays: &[RelayUrl]) -> Builder {
    let transport = QuicTransportConfig::builder()
        .stream_receive_window(VarInt::from_u32(WINDOW / 2))
        .receive_window(VarInt::from_u32(WINDOW))
        .send_window(WAITING)
        .congestion_controller_factory(Arc::new(Bbr3Config::default()))
        .build();
    let relays = if relays.is_empty() {
        RelayMode::Default
    } else {
        RelayMode::Custom(RelayMap::from_iter(relays.iter().cloned()))
    };

    iroh::Endpoint::builder(presets::Minimal)
        .relay_mode(relays)
        .portmapper_config(PortmapperConfig::Disabled)
        .transport_config(transport)
}

/// What is left in the queue of a part goes before the next one
pub fn oldest_first(stream: &SendStream) {
    let order = i32::try_from(stream.id().index()).unwrap_or(i32::MAX);

    let _ = stream.set_priority(-order);
}
