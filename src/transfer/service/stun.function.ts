import { randomBytes } from 'node:crypto';

import { IAddress } from '../protocol/doors.function';

/** What we need of STUN (RFC 8489): to ask for our own address, and to know whom a browser is calling */
const COOKIE = 0x2112a442;
const HEADER = 20;
const REQUEST = 0x0001;
const RESPONSE = 0x0101;
const USERNAME = 0x0006;
const XOR_MAPPED_ADDRESS = 0x0020;
const IPV4 = 1;

function attribute(message: Buffer, wanted: number): Buffer | undefined {
    for (let at = HEADER; at + 4 <= message.length; ) {
        const length = message.readUInt16BE(at + 2);

        if (message.readUInt16BE(at) === wanted && at + 4 + length <= message.length) {
            return message.subarray(at + 4, at + 4 + length);
        }

        // They are filled up to 4 bytes
        at += 4 + Math.ceil(length / 4) * 4;
    }

    return undefined;
}

const is = (message: Buffer, type: number) =>
    message.length >= HEADER && message.readUInt16BE(0) === type && message.readUInt32BE(4) === COOKIE;

/** Each one is different. The answer has the same `id` */
export function askAddress(): { id: string; message: Buffer } {
    const id = randomBytes(12);
    const start = Buffer.alloc(8);

    start.writeUInt16BE(REQUEST, 0);
    start.writeUInt32BE(COOKIE, 4);

    return { id: id.toString('hex'), message: Buffer.concat([start, id]) };
}

/** The answer of a STUN server. Nothing when it is another thing */
export function readAddress(message: Buffer): (IAddress & { id: string }) | undefined {
    const value = is(message, RESPONSE) ? attribute(message, XOR_MAPPED_ADDRESS) : undefined;

    if (value?.length !== 8 || value[1] !== IPV4) {
        return undefined;
    }

    const address = (value.readUInt32BE(4) ^ COOKIE) >>> 0;

    return {
        id: message.toString('hex', 8, HEADER),
        address: [24, 16, 8, 0].map((bits) => (address >>> bits) & 255).join('.'),
        port: value.readUInt16BE(2) ^ (COOKIE >>> 16),
    };
}

/** Which of our connections a browser calls, by its `ufrag`. Nothing when it does not call */
export function calledBy(message: Buffer): string | undefined {
    return is(message, REQUEST) ? attribute(message, USERNAME)?.toString().split(':')[0] : undefined;
}
