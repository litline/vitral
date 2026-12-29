/**
 * A browser in a `variable` network can not say where to call it (`natOf`). Instead, it calls the service from many
 * connections at once, the doors, and each one goes out through a port that nobody knows. The service calls ports at
 * random until it finds one of them, which takes few calls because there are many: it is the paradox of the birthdays.
 *
 * The doors go inside the usual descriptions, in lines that whoever does not know them ignores. So it does not matter
 * which side is older, nor who carries them from one to the other
 */
export interface IDoor {
    ufrag: string;
    pwd: string;
    /** SHA-256 of its certificate */
    fingerprint: string;
}

export interface IAddress {
    address: string;
    port: number;
}

/** The service finds one of 64 in some 700 calls, and 95 % of the times in 3,000 */
export const DOORS = 64;

const DOOR = /^a=x-door:([\w+/-]{4,256}) ([\w+/-]{22,256}) ((?:[\dA-F]{2}:){31}[\dA-F]{2})\r?$/gim;
const AT = /^a=x-doors-at:(\d+\.\d+\.\d+\.\d+) (\d+)\r?$/im;
const OURS = /^a=x-door.*(?:\r?\n|$)/gim;
const CANDIDATES = /^a=(?:candidate|end-of-candidates).*(?:\r?\n|$)/gim;

const lines = (sdp: string, more: string[]) => [sdp.trimEnd(), ...more, ''].join('\r\n');

/** What makes a connection different from the others of the same browser */
export function doorOf(sdp: string): IDoor | undefined {
    const [, ufrag] = /^a=ice-ufrag:(\S+)/m.exec(sdp) ?? [];
    const [, pwd] = /^a=ice-pwd:(\S+)/m.exec(sdp) ?? [];
    const [, fingerprint] = /^a=fingerprint:sha-256 (\S+)/im.exec(sdp) ?? [];

    return ufrag && pwd && fingerprint ? { ufrag, pwd, fingerprint } : undefined;
}

/** `at` is where the service waits for all of them */
export function writeDoors(sdp: string, doors: IDoor[], at?: IAddress): string {
    return lines(sdp, [
        ...doors.map(({ ufrag, pwd, fingerprint }) => `a=x-door:${ufrag} ${pwd} ${fingerprint}`),
        ...(at ? [`a=x-doors-at:${at.address} ${at.port}`] : []),
    ]);
}

/** `sdp` is the description without them. No more than the ones there can be: it comes from outside */
export function readDoors(sdp: string): { sdp: string; doors: IDoor[]; at?: IAddress } {
    const [, address, port] = AT.exec(sdp) ?? [];

    return {
        sdp: sdp.replace(OURS, ''),
        doors: [...sdp.matchAll(DOOR)]
            .slice(0, DOORS)
            .map(([, ufrag, pwd, fingerprint]) => ({ ufrag, pwd, fingerprint })),
        at: address ? { address, port: Number(port) } : undefined,
    };
}

/** The whole description of a door, from any other one of the same side. Without `at`, it does not say where it is */
export function describeDoor(sdp: string, { ufrag, pwd, fingerprint }: IDoor, at?: IAddress): string {
    const own = sdp
        .replace(OURS, '')
        .replace(CANDIDATES, '')
        .replace(/^(a=ice-ufrag:)\S+/gm, (_, name) => name + ufrag)
        .replace(/^(a=ice-pwd:)\S+/gm, (_, name) => name + pwd)
        .replace(/^(a=fingerprint:)sha-256 \S+/gim, (_, name) => `${name}sha-256 ${fingerprint}`);

    return lines(
        own,
        at
            ? [
                  `a=candidate:1 1 UDP 1686052607 ${at.address} ${at.port} typ srflx raddr 0.0.0.0 rport 0`,
                  'a=end-of-candidates',
              ]
            : [],
    );
}
