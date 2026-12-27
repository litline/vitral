/**
 * Does something with each one, a few at once, starting them in order. When one fails no more are started, and it waits
 * for the ones that had: whoever tries again finds everything still
 */
export async function inLanes<T, R>(items: T[], work: (item: T, index: number) => Promise<R>, lanes = 4): Promise<R[]> {
    const results: R[] = [];
    const errors: unknown[] = [];
    let next = 0;

    const lane = async () => {
        while (next < items.length && !errors.length) {
            const index = next++;

            try {
                results[index] = await work(items[index], index);
            } catch (error) {
                errors.push(error);
            }
        }
    };

    await Promise.all(Array.from({ length: lanes }, lane));

    if (errors.length) {
        throw errors[0];
    }

    return results;
}
