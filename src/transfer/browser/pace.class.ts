const MIN = 2;
const START = 4;
/** With 16 the network of a phone answered much slower and gave less (docs/diseno.md, section 5) */
const MAX = 12;

/** Samples without changing before looking again if one more helps */
const PATIENCE = 10;

/**
 * How many connections at once. One more while each one brings more speed, and one less when the network starts to
 * answer slowly, because then everything else in that network goes slowly too
 */
export class Pace {
    public target = START;

    private best = 0;
    private quickest = Infinity;
    private still = 0;

    constructor(private readonly max = MAX) {}

    /** Every few seconds, with all of them working */
    public sample(speed: number, roundTrip?: number) {
        this.quickest = Math.min(this.quickest, roundTrip ?? Infinity);

        if (roundTrip && roundTrip > Math.max(this.quickest * 3, this.quickest + 150)) {
            this.change(-1, speed);
        } else if (speed > this.best * 1.05 || ++this.still >= PATIENCE) {
            this.change(1, speed);
        }
    }

    private change(step: number, speed: number) {
        this.target = Math.min(this.max, Math.max(MIN, this.target + step));
        this.best = speed;
        this.still = 0;
    }
}
