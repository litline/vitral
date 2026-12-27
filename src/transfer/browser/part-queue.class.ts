import { IConnection } from './connection.interface';
import { ConnectionBlockedError, ConnectionLostError, PartError } from './errors';
import { Pace } from './pace.class';

/** What has parts to move */
export interface IPartJob {
    /** Parts that nobody has taken */
    readonly left: number;
    /** Takes one. Nothing when there is none, or when it has to wait for others */
    next(): number | undefined;
    /** It could not be done, and it will be tried again */
    giveBack(part: number): void;
    run(part: number, connection: IConnection): Promise<void>;
    /** The permission is old: asks for another one */
    renew(): Promise<void>;
    /** Nothing else can be done */
    fail(error: unknown): void;
}

/**
 * - `idle`: nothing to do
 * - `connecting`: nothing is moving yet, or not anymore
 * - `working`
 * - `offline`: the API can not be reached
 * - `unavailable`: the API answers, but nobody can move the parts
 * - `blocked`: this network does not let connect directly
 */
export type QueueState = 'idle' | 'connecting' | 'working' | 'offline' | 'unavailable' | 'blocked';

export interface IPartQueueOptions {
    open(): Promise<IConnection>;
    onState(state: QueueState): void;
    pace?: Pace;
    /** Milliseconds of the first wait. Every one is twice the one before, up to 30 times this */
    delay?: number;
}

const MAX_ATTEMPTS = 5;
const SAMPLE = 3000;
/** Opening a connection takes a moment: they stay for a while, in case something else comes */
const LINGER = 10_000;
/** One that does not open can be bad luck: out of 8, one usually fails */
const BLOCKED_AFTER = 3;

const HOPELESS: string[] = ['NOT_FOUND', 'NO_SPACE'];

/**
 * Moves the parts of every transfer, sharing the connections. The first transfer that arrived goes first, and the
 * connections it does not need go to the next one
 */
export class PartQueue {
    private readonly jobs: IPartJob[] = [];
    /** With the job each one is working for, if any */
    private readonly connections = new Map<IConnection, IPartJob | undefined>();
    private readonly attempts = new Map<IPartJob, Map<number, number>>();
    private readonly pace: Pace;
    private readonly delay: number;

    private opening = 0;
    private failures = 0;
    private blocked = 0;
    private retrying?: ReturnType<typeof setTimeout>;
    private sampling?: ReturnType<typeof setInterval>;
    private closing?: ReturnType<typeof setTimeout>;
    private bytes = 0;
    private state: QueueState = 'idle';
    private problem: QueueState = 'connecting';

    constructor(private readonly options: IPartQueueOptions) {
        this.pace = options.pace ?? new Pace();
        this.delay = options.delay ?? 1000;
    }

    public add(job: IPartJob) {
        if (!this.jobs.includes(job)) {
            this.jobs.push(job);
            this.attempts.set(job, new Map());
        }

        this.pump();
    }

    /** All its parts are done */
    public finish(job: IPartJob) {
        const index = this.jobs.indexOf(job);

        if (index >= 0) {
            this.jobs.splice(index, 1);
            this.attempts.delete(job);
            this.pump();
        }
    }

    /** What it was doing is left halfway */
    public remove(job: IPartJob) {
        // There is no way to stop a part, other than closing where it goes through
        this.connections.forEach((current, connection) => current === job && this.drop(connection));
        this.finish(job);
    }

    /** Closes everything */
    public close() {
        this.jobs.length = 0;
        this.rest();
        clearTimeout(this.closing);
        [...this.connections.keys()].forEach((connection) => this.drop(connection));
    }

    /** Bytes that have just passed, to know if it goes faster or slower */
    public count(bytes: number) {
        this.bytes += bytes;
    }

    /** The network came back, or a job has parts again: there is no reason to go on waiting */
    public wake() {
        clearTimeout(this.retrying);
        this.retrying = undefined;
        this.pump();
    }

    private pump() {
        if (!this.jobs.length) {
            this.rest();
            return;
        }

        clearTimeout(this.closing);
        this.closing = undefined;
        this.sampling ??= setInterval(() => void this.sample(), SAMPLE);

        for (const [connection, job] of this.connections) {
            if (!job) {
                this.give(connection);
            }
        }

        const busy = [...this.connections.values()].filter((job) => job).length;
        const left = this.jobs.reduce((sum, job) => sum + job.left, 0);
        // One without work means that nobody can give parts now
        const missing = busy < this.connections.size ? 0 : Math.min(this.pace.target - busy, left) - this.opening;

        for (let index = 0; index < missing && !this.retrying; index++) {
            void this.connect();
        }

        this.show();
    }

    private give(connection: IConnection) {
        for (const job of this.jobs) {
            const part = job.next();

            if (part !== undefined) {
                this.connections.set(connection, job);
                void this.run(job, part, connection);
                return;
            }
        }
    }

    private async run(job: IPartJob, part: number, connection: IConnection) {
        try {
            await job.run(part, connection);
            this.attempts.get(job)?.delete(part);
        } catch (error) {
            if (error instanceof ConnectionLostError) {
                this.drop(connection);
            }

            // It was removed: nobody waits for it
            if (this.jobs.includes(job)) {
                await this.again(job, part, error);
            }
        }

        if (this.connections.has(connection)) {
            this.connections.set(connection, undefined);

            // There were too many
            if (this.connections.size > this.pace.target) {
                this.drop(connection);
            }
        }

        this.pump();
    }

    private async again(job: IPartJob, part: number, error: unknown) {
        // It is not its fault
        if (error instanceof ConnectionLostError) {
            job.giveBack(part);
            return;
        }

        const attempts = this.attempts.get(job)!;
        const attempt = (attempts.get(part) ?? 0) + 1;

        attempts.set(part, attempt);

        if (!(error instanceof PartError) || HOPELESS.includes(error.code) || attempt >= MAX_ATTEMPTS) {
            this.giveUp(job, error);
            return;
        }

        try {
            if (error.code === 'FORBIDDEN') {
                await job.renew();
            } else {
                await this.wait(attempt - 1);
            }

            job.giveBack(part);
        } catch (reason) {
            this.giveUp(job, reason);
        }
    }

    private giveUp(job: IPartJob, error: unknown) {
        if (this.jobs.includes(job)) {
            this.remove(job);
            job.fail(error);
        }
    }

    private async connect() {
        this.opening++;

        try {
            const connection = await this.options.open();

            this.failures = 0;
            this.blocked = 0;
            this.connections.set(connection, undefined);
            this.opening--;
        } catch (error) {
            this.opening--;
            this.failures++;
            this.blocked = error instanceof ConnectionBlockedError ? this.blocked + 1 : 0;
            this.problem = this.explain(error);
            const { status } = error as { status?: number };

            // The session is over, or the link is closed: nobody will open anything
            if (status === 401 || status === 403 || status === 404) {
                [...this.jobs].forEach((job) => this.giveUp(job, error));
            } else {
                this.retrying ??= setTimeout(() => this.wake(), this.backoff(this.failures - 1));
            }
        }

        this.pump();
    }

    private explain(error: unknown): QueueState {
        if (this.blocked) {
            return this.blocked >= BLOCKED_AFTER ? 'blocked' : 'connecting';
        }

        return (error as { status?: number }).status ? 'unavailable' : 'offline';
    }

    private drop(connection: IConnection) {
        this.connections.delete(connection);
        connection.close();
    }

    private rest() {
        this.closing ??= setTimeout(() => {
            [...this.connections.keys()].forEach((connection) => this.drop(connection));
        }, LINGER);
        clearInterval(this.sampling);
        clearTimeout(this.retrying);
        this.sampling = undefined;
        this.retrying = undefined;
        this.failures = 0;
        this.blocked = 0;
        this.show();
    }

    private show() {
        let state: QueueState = 'idle';

        if (this.jobs.length) {
            state = this.connections.size ? 'working' : this.failures ? this.problem : 'connecting';
        }

        if (state !== this.state) {
            this.state = state;
            this.options.onState(state);
        }
    }

    private async sample() {
        const { bytes } = this;
        const working = [...this.connections].filter(([, job]) => job).map(([connection]) => connection);

        this.bytes = 0;

        // With fewer than it wants to have, it says nothing about how many are better
        if (working.length < this.pace.target) {
            return;
        }

        const trips = (await Promise.all(working.map((connection) => connection.roundTrip().catch(() => undefined))))
            .filter((trip) => trip !== undefined)
            .sort((a, b) => a - b);

        this.pace.sample((bytes * 1000) / SAMPLE, trips[trips.length >> 1]);
        this.pump();
    }

    private backoff(times: number) {
        return this.delay * Math.min(30, 2 ** times);
    }

    private wait(times: number) {
        return new Promise((resolve) => setTimeout(resolve, this.backoff(times)));
    }
}
