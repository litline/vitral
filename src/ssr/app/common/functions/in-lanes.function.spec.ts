import { inLanes } from './in-lanes.function';

const later = (ms = 0) => new Promise((resolve) => setTimeout(resolve, ms));

describe('inLanes', () => {
    it('should do a few at once, and give the results in order', async () => {
        let now = 0;
        let most = 0;
        const results = await inLanes(
            [3, 1, 2, 0],
            async (number, index) => {
                most = Math.max(most, ++now);
                await later(number);
                now--;

                return `${index}:${number}`;
            },
            2,
        );

        expect(results).toStrictEqual(['0:3', '1:1', '2:2', '3:0']);
        expect(most).toBe(2);
    });

    it('should not start more when one fails, and wait for the ones that had started', async () => {
        const done: number[] = [];
        const work = async (number: number) => {
            await later(number === 1 ? 0 : 10);

            if (number === 1) {
                throw new Error('no');
            }

            done.push(number);
        };

        await expect(inLanes([0, 1, 2, 3], work, 2)).rejects.toThrow('no');
        expect(done).toStrictEqual([0]);
    });
});
