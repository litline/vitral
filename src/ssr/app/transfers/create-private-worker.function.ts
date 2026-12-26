/** Apart, so the builder finds it and packs the worker */
export const createPrivateWorker = () =>
    new Worker(new URL('../../../transfer/browser/stores/private-store.worker', import.meta.url), { type: 'module' });
