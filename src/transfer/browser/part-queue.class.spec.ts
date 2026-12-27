import { IConnection } from './connection.interface';
import { ConnectionBlockedError, ConnectionLostError, PartError } from './errors';
import { Pace } from './pace.class';
import { IPartJob, PartQueue, QueueState } from './part-queue.class';

const connection = (): IConnection => ({
    get: vi.fn(),
    put: vi.fn(),
    roundTrip: async () => 20,
    close: vi.fn(),
});

/** Parts from 0. `work` decides what happens with each one */
class Job implements IPartJob {
    public readonly done: number[] = [];
    public readonly pending: number[];
    public readonly renew = vi.fn(async () => {});
    public readonly fail = vi.fn();

    constructor(
        count: number,
        private readonly work: (part: number, connection: IConnection) => Promise<void> = async () => {},
    ) {
        this.pending = Array.from({ length: count }, (_, part) => part);
    }

    public get left() {
        return this.pending.length;
    }

    public next() {
        return this.pending.shift();
    }

    public giveBack(part: number) {
        this.pending.unshift(part);
    }

    public async run(part: number, through: IConnection) {
        await this.work(part, through);
        this.done.push(part);
    }
}

describe('PartQueue', () => {
    const open = vi.fn<() => Promise<IConnection>>();
    const states: QueueState[] = [];
    let queue: PartQueue;

    beforeEach(() => {
        states.length = 0;
        open.mockImplementation(async () => connection());
        queue = new PartQueue({ open, onState: (state) => states.push(state), delay: 1 });
    });
    afterEach(() => queue.close());

    it('should move every part with several connections at once', async () => {
        let now = 0;
        let most = 0;
        const job = new Job(20, async () => {
            most = Math.max(most, ++now);
            await new Promise((resolve) => setTimeout(resolve, 1));
            now--;
        });
        queue.add(job);

        await vi.waitFor(() => expect(job.done).toHaveLength(20));
        expect(most).toBe(4);
        expect(open).toHaveBeenCalledTimes(4);
        queue.finish(job);
        expect(states).toStrictEqual(['connecting', 'working', 'idle']);
    });

    it('should not open more connections than parts, and use them again', async () => {
        const first = new Job(1);
        queue.add(first);
        await vi.waitFor(() => expect(first.done).toHaveLength(1));
        queue.finish(first);
        const second = new Job(1);
        queue.add(second);
        await vi.waitFor(() => expect(second.done).toHaveLength(1));

        expect(open).toHaveBeenCalledTimes(1);
    });

    it('should give the parts of a lost connection to another one, as many times as needed', async () => {
        let losses = 12;
        const lost: IConnection[] = [];
        const job = new Job(3, async (_, through) => {
            expect(lost).not.toContain(through);

            if (losses-- > 0) {
                lost.push(through);
                throw new ConnectionLostError();
            }
        });
        queue.add(job);

        await vi.waitFor(() => expect(job.done.sort()).toStrictEqual([0, 1, 2]));
        expect(job.fail).not.toHaveBeenCalled();
        lost.forEach((one) => expect(one.close).toHaveBeenCalled());
    });

    it('should try again what the server could not do, but not for ever', async () => {
        let errors = 4;
        const patient = new Job(1, async () => {
            if (errors-- > 0) {
                throw new PartError('UNAVAILABLE');
            }
        });
        queue.add(patient);
        await vi.waitFor(() => expect(patient.done).toStrictEqual([0]));

        const hopeless = new Job(1, async () => {
            throw new PartError('CORRUPT');
        });
        queue.add(hopeless);
        await vi.waitFor(() => expect(hopeless.fail).toHaveBeenCalledWith(new PartError('CORRUPT')));
    });

    it.each([new PartError('NOT_FOUND'), new PartError('NO_SPACE'), new Error('disk')])(
        'should stop at once with %s, and go on with the others',
        async (error) => {
            const run = vi.fn().mockRejectedValue(error);
            const broken = new Job(1, run);
            const fine = new Job(2);
            queue.add(broken);
            queue.add(fine);

            await vi.waitFor(() => expect(fine.done).toHaveLength(2));
            expect(broken.fail).toHaveBeenCalledExactlyOnceWith(error);
            expect(run).toHaveBeenCalledTimes(1);
        },
    );

    it('should ask for another permission when the one it has is old', async () => {
        let old = true;
        const job = new Job(1, async () => {
            if (old) {
                throw new PartError('FORBIDDEN');
            }
        });
        job.renew.mockImplementation(async () => void (old = false));
        queue.add(job);

        await vi.waitFor(() => expect(job.done).toHaveLength(1));
        expect(job.renew).toHaveBeenCalledTimes(1);
    });

    it('should forget what it was doing for one that is removed', async () => {
        const used: IConnection[] = [];
        const job = new Job(4, async (_, through) => {
            used.push(through);
            await new Promise((_resolve, reject) => {
                vi.mocked(through.close).mockImplementation(() => reject(new ConnectionLostError()));
            });
        });
        queue.add(job);
        await vi.waitFor(() => expect(used).toHaveLength(4));

        queue.remove(job);
        await vi.waitFor(() => used.forEach((one) => expect(one.close).toHaveBeenCalled()));
        expect(job.pending).toHaveLength(0);
        expect(job.fail).not.toHaveBeenCalled();
        expect(states.at(-1)).toBe('idle');
    });

    it.each<[string, Error, QueueState]>([
        ['there is no network', new TypeError('fetch failed'), 'offline'],
        ['nobody moves the parts', Object.assign(new Error(), { status: 503 }), 'unavailable'],
        ['this network does not let them', new ConnectionBlockedError(), 'blocked'],
    ])('should say that %s, and go on when it is solved', async (_, error, state) => {
        open.mockRejectedValue(error);
        const job = new Job(1);
        queue.add(job);
        await vi.waitFor(() => expect(states.at(-1)).toBe(state));

        open.mockImplementation(async () => connection());
        queue.wake();
        await vi.waitFor(() => expect(job.done).toHaveLength(1));
        expect(job.fail).not.toHaveBeenCalled();
    });

    it('should stop when the session is over', async () => {
        const error = Object.assign(new Error(), { status: 401 });
        open.mockRejectedValue(error);
        const jobs = [new Job(1), new Job(1)];
        jobs.forEach((job) => queue.add(job));

        await vi.waitFor(() => jobs.forEach((job) => expect(job.fail).toHaveBeenCalledWith(error)));
    });

    it('should have more connections while they bring more speed', async () => {
        vi.useFakeTimers();
        const job = new Job(1000, async () => {
            await new Promise((resolve) => setTimeout(resolve, 100));
            queue.count(1000);
        });
        queue.add(job);
        await vi.advanceTimersByTimeAsync(10_000);
        vi.useRealTimers();

        expect(open.mock.calls.length).toBeGreaterThan(5);
    });
});

describe('Pace', () => {
    it('should stay lower for whoever comes with a link', () => {
        const pace = new Pace(8);

        Array.from({ length: 20 }, (_, index) => pace.sample(1000 * (index + 1), 20));
        expect(pace.target).toBe(8);
    });

    it('should grow while it goes faster, and then stay', () => {
        const pace = new Pace();

        [100, 130, 131, 129].forEach((speed) => pace.sample(speed, 20));
        expect(pace.target).toBe(6);
        Array.from({ length: 10 }, () => pace.sample(130, 20));
        expect(pace.target).toBe(7);
        Array.from({ length: 20 }, (_, index) => pace.sample(1000 * (index + 1), 20));
        expect(pace.target).toBe(12);
    });

    it('should use fewer when the network starts to answer slowly', () => {
        const pace = new Pace();

        pace.sample(100, 20);
        Array.from({ length: 10 }, () => pace.sample(1000, 400));
        expect(pace.target).toBe(2);
    });

    it('should not mind a network that is always slow, nor not knowing it', () => {
        const pace = new Pace();

        pace.sample(100, 400);
        pace.sample(200);
        expect(pace.target).toBe(6);
    });
});
