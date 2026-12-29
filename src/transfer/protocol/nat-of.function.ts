/**
 * How a network gives addresses to who is behind it:
 * - `steady`: always the same one, so whoever is told it can call back
 * - `variable`: another port for each one that is called. What a STUN server sees is of no use for anybody else, and some
 *   companies of phones do it with all their customers (CGNAT)
 * - `unknown`: no STUN server answered. UDP may not go through
 */
export type Nat = 'steady' | 'unknown' | 'variable';

const SEEN = /^a=candidate:\S+ 1 udp \d+ (\d+\.\d+\.\d+\.\d+) (\d+) typ srflx/gim;

/** What a session description says of its network, with two STUN servers or more. `address` is how it is seen outside */
export function natOf(sdp: string): { nat: Nat; address?: string } {
    const ports = new Map<string, Set<string>>();

    for (const [, address, port] of sdp.matchAll(SEEN)) {
        ports.set(address, (ports.get(address) ?? new Set()).add(port));
    }

    const seen = [...ports];
    // With two ways out, each one has its own address
    const [address] = seen.find(([, { size }]) => size > 1) ?? [];

    return address ? { nat: 'variable', address } : { nat: seen.length ? 'steady' : 'unknown', address: seen[0]?.[0] };
}
