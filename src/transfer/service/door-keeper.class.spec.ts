import { doorOf, IDoor } from '../protocol/doors.function';

import { DoorKeeper, IBehind } from './door-keeper.class';
import type { Front } from './front.class';

const fingerprint = Array(32).fill('AB').join(':');
const door = (name: string): IDoor => ({ ufrag: name, pwd: 'p'.repeat(24), fingerprint });
const describeOf = ({ ufrag, pwd }: IDoor) =>
    `v=0\r\na=ice-ufrag:${ufrag}\r\na=ice-pwd:${pwd}\r\na=fingerprint:sha-256 ${fingerprint}\r\n`;
const seen = (address: string, ...ports: number[]) =>
    describeOf(door('first')) + ports.map((port) => `a=candidate:1 1 udp 1 ${address} ${port} typ srflx\r\n`).join('');

describe('DoorKeeper', () => {
    const doors = [door('one1'), door('two2')];
    const offer = { id: '1', user: 'app:surco:ada', sdp: seen('203.0.113.7', 1, 2), stunUrls: ['stun:a'] };
    const at = { address: '198.51.100.4', port: 5000 };
    const onResult = vi.fn();
    const close = vi.fn();
    let behind: IBehind[];
    let front: { at: typeof at; knocks: number; serve: ReturnType<typeof vi.fn>; knock: ReturnType<typeof vi.fn>; close: ReturnType<typeof vi.fn> };
    let openFront: ReturnType<typeof vi.fn>;
    let accept: ReturnType<typeof vi.fn>;
    let keeper: DoorKeeper;

    beforeEach(() => {
        vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
        behind = [];
        front = { at, knocks: 0, serve: vi.fn(), knock: vi.fn(), close: vi.fn() };
        openFront = vi.fn(async () => front as unknown as Front);
        accept = vi.fn(async (connection: IBehind) => {
            const index = behind.push(connection) - 1;

            return { sdp: describeOf(door(`our${index}`)), close: () => close(index) };
        });
        keeper = new DoorKeeper({ accept, onResult, openFront } as never);
    });
    afterEach(() => vi.useRealTimers());

    it('should put a connection behind each door, and look for them', async () => {
        await expect(keeper.open(offer, doors)).resolves.toStrictEqual({ doors: [door('our0'), door('our1')], at });

        expect(behind.map(({ sdp }) => doorOf(sdp))).toStrictEqual(doors);
        expect(behind[0].sdp).not.toContain('candidate');
        expect(front.serve).toHaveBeenCalledExactlyOnceWith(['our0', 'our1'], behind[0].port);
        expect(front.knock).toHaveBeenCalledExactlyOnceWith('203.0.113.7', { knocks: 3000 });
        // One at a time
        await expect(keeper.open(offer, doors)).resolves.toBeUndefined();
    });

    it('should leave only what has opened, until it closes', async () => {
        await keeper.open(offer, doors);
        front.knocks = 700;
        vi.advanceTimersByTime(1500);
        behind[1].onOpen();
        expect(onResult).toHaveBeenCalledExactlyOnceWith({
            user: 'app:surco:ada',
            opened: true,
            knocks: 700,
            milliseconds: 1500,
        });

        vi.advanceTimersByTime(20_000);
        expect(new Set(close.mock.calls.flat())).toStrictEqual(new Set([0]));
        expect(front.close).not.toHaveBeenCalled();
        behind[1].onClose();
        expect(front.close).toHaveBeenCalled();
        expect(onResult).toHaveBeenCalledOnce();
    });

    it('should give up, and let the router forget', async () => {
        await keeper.open(offer, doors);
        front.knocks = 3000;
        vi.advanceTimersByTime(12_000);
        expect(onResult).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ opened: false, knocks: 3000 }));
        expect(front.close).toHaveBeenCalled();

        // What is left is for a shorter one, and then for none
        await expect(keeper.open(offer, doors)).resolves.toBeDefined();
        expect(front.knock).toHaveBeenLastCalledWith('203.0.113.7', { knocks: 1500 });
        front.knocks = 1500;
        vi.advanceTimersByTime(12_000);
        front.knocks = 0;
        await expect(keeper.open(offer, doors)).resolves.toBeDefined();
        expect(front.knock.mock.lastCall![1].knocks).toBeLessThan(3000);
        vi.advanceTimersByTime(60_000);
        await expect(keeper.open(offer, doors)).resolves.toBeDefined();
        expect(front.knock).toHaveBeenLastCalledWith('203.0.113.7', { knocks: 3000 });
    });

    it.each([
        ['whoever comes with a link', { user: 'link:1' }],
        ['a network that says where to call', { sdp: seen('203.0.113.7', 1) }],
        ['a network of a house', { sdp: seen('192.168.1.7', 1, 2) }],
        ['this machine', { sdp: seen('127.0.0.1', 1, 2) }],
        ['what is not an address', { sdp: seen('999.1.1.1', 1, 2) }],
    ])('should not call anybody for %s', async (_, change) => {
        await expect(keeper.open({ ...offer, ...change }, doors)).resolves.toBeUndefined();
        expect(openFront).not.toHaveBeenCalled();
    });

    it('should not stay halfway when something fails', async () => {
        openFront.mockResolvedValueOnce(undefined);
        await expect(keeper.open(offer, doors)).resolves.toBeUndefined();
        openFront.mockRejectedValueOnce(new Error('no sockets'));
        await expect(keeper.open(offer, doors)).resolves.toBeUndefined();
        accept.mockResolvedValueOnce({ close: () => close('bad') });
        await expect(keeper.open(offer, doors)).resolves.toBeUndefined();
        expect(close).toHaveBeenCalledWith('bad');
        accept.mockRejectedValueOnce(new Error('no memory'));
        await expect(keeper.open(offer, doors)).resolves.toBeUndefined();
        expect(front.close).toHaveBeenCalledTimes(2);

        await expect(keeper.open(offer, doors)).resolves.toBeDefined();
    });
});
