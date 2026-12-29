import { describeDoor, doorOf, DOORS, IDoor, readDoors, writeDoors } from './doors.function';
import { natOf } from './nat-of.function';

const print = (byte: string) => Array(32).fill(byte).join(':');
const door = (index: number): IDoor => ({ ufrag: `uf+${index}`, pwd: 'p'.repeat(22) + index, fingerprint: print('AB') });
const sdp = [
    'v=0',
    `a=fingerprint:sha-256 ${print('0F')}`,
    'm=application 9 UDP/DTLS/SCTP webrtc-datachannel',
    'a=candidate:1 1 udp 2113937151 0a1b.local 4000 typ host',
    'a=candidate:2 1 udp 1677729535 203.0.113.7 4000 typ srflx raddr 0.0.0.0 rport 0',
    'a=end-of-candidates',
    'a=ice-ufrag:mine',
    `a=ice-pwd:${'q'.repeat(24)}`,
    'a=setup:actpass',
    '',
].join('\r\n');

describe('doors', () => {
    it('should go inside of a description, and come out as they were', () => {
        const doors = [door(1), door(2)];
        const at = { address: '198.51.100.4', port: 5000 };
        const written = writeDoors(sdp, doors, at);

        expect(readDoors(written)).toStrictEqual({ sdp, doors, at });
        expect(readDoors(sdp)).toStrictEqual({ sdp, doors: [], at: undefined });
        expect(readDoors(writeDoors(sdp, Array.from({ length: 500 }, (_, index) => door(index)))).doors).toHaveLength(DOORS);
    });

    it('should not take what is not a door', () => {
        const bad = [`uf ${'p'.repeat(22)} ${print('AB')}`, `good short ${print('AB')}`, `good ${'p'.repeat(22)} AB:CD`];
        const written = sdp + bad.map((one) => `a=x-door:${one}\r\n`).join('');

        expect(readDoors(written)).toStrictEqual({ sdp, doors: [], at: undefined });
    });

    it('should describe a door as the connection that it is', () => {
        const hidden = describeDoor(writeDoors(sdp, [door(3)]), door(1));
        expect(doorOf(hidden)).toStrictEqual(door(1));
        expect(hidden).not.toMatch(/candidate|x-door/);
        expect(hidden).toContain('a=setup:actpass');

        const known = describeDoor(sdp, door(1), { address: '198.51.100.4', port: 5000 });
        expect(known.match(/^a=candidate.*$/gm)).toStrictEqual([
            'a=candidate:1 1 UDP 1686052607 198.51.100.4 5000 typ srflx raddr 0.0.0.0 rport 0',
        ]);
        expect(doorOf('v=0')).toBeUndefined();
    });
});

describe('natOf', () => {
    const seen = (...places: string[]) =>
        places.map((place) => `a=candidate:1 1 UDP 1 ${place} typ srflx raddr 0.0.0.0 rport 0\r\n`).join('');

    it.each([
        ['one port for all', seen('203.0.113.7 4000'), 'steady', '203.0.113.7'],
        ['another port for each one', seen('203.0.113.7 4000', '203.0.113.7 4001'), 'variable', '203.0.113.7'],
        ['two ways out', seen('203.0.113.7 4000', '198.51.100.4 4001'), 'steady', '203.0.113.7'],
        ['two ways out, one of them variable', seen('203.0.113.7 1', '198.51.100.4 1', '198.51.100.4 2'), 'variable', '198.51.100.4'],
        ['only IPv6', seen('2001:db8::1 4000', '2001:db8::1 4001'), 'unknown', undefined],
        ['nothing from outside', 'a=candidate:1 1 udp 1 192.168.1.2 4000 typ host\r\n', 'unknown', undefined],
    ])('should know a network with %s', (_, text, nat, address) => {
        expect(natOf(text)).toStrictEqual({ nat, address });
    });
});
