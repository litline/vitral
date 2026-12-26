use std::sync::Arc;

use iroh::endpoint::{Builder, PortmapperConfig, QuicTransportConfig, VarInt, presets};
use iroh::{RelayMap, RelayMode, RelayUrl};
use noq_proto::congestion::Bbr3Config;

pub const ALPN: &[u8] = b"vitral/parts/1";

/// Bytes that can be on their way: 1 Gbps with 250 ms, and a bit more
const WINDOW: u32 = 48 << 20;

/// How both sides connect. Without relays, the public ones of iroh.
///
/// - The addresses are not published anywhere: the API gives them to whoever is logged in.
/// - It does not ask the router to open ports (UPnP): it was decided that there is none.
/// - BBR: with the usual one (Cubic), any packet that is lost stops it (docs/diseno.md, section 5).
pub fn builder(relays: &[RelayUrl]) -> Builder {
    let transport = QuicTransportConfig::builder()
        .stream_receive_window(VarInt::from_u32(WINDOW / 2))
        .receive_window(VarInt::from_u32(WINDOW))
        .send_window(WINDOW.into())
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
