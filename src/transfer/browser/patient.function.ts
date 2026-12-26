/** Does something with the API, waiting for the network to come back as long as it takes. Any other answer is final */
export async function patient<T>(work: () => Promise<T>, signal: AbortSignal, delay = 2000): Promise<T> {
    for (;;) {
        signal.throwIfAborted();

        try {
            return await work();
        } catch (error) {
            const { status } = error as { status?: number };

            if (status && status < 500) {
                throw error;
            }

            await new Promise<void>((resolve) => {
                const finish = () => {
                    clearTimeout(timer);
                    signal.removeEventListener('abort', finish);
                    resolve();
                };
                const timer = setTimeout(finish, delay);

                signal.addEventListener('abort', finish);
            });
        }
    }
}
