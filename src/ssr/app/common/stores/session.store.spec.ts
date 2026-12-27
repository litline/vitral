import { TestBed } from '@angular/core/testing';

import { ADA_ME, getApi } from '@mocks/api.mock';
import { provideAppTesting } from '@mocks/app-testing.mock';

import { SessionStore } from './session.store';

describe('SessionStore', () => {
    const api = getApi();
    let store: SessionStore;

    beforeEach(() => {
        TestBed.configureTestingModule({ providers: provideAppTesting(api) });
        store = TestBed.inject(SessionStore);
    });

    it.each([
        ['ready', () => api.me.mockResolvedValue(ADA_ME)],
        [
            'forbidden',
            () => api.me.mockResolvedValue({ ...ADA_ME, permissions: [] }),
        ],
        ['anonymous', () => api.me.mockRejectedValue({ status: 401 })],
        ['error', () => api.me.mockRejectedValue({ status: 503 })],
    ])('should be %s', async (state, prepare) => {
        prepare();
        await store.load();

        expect(store.state()).toBe(state);
    });

    it('should share only with the permission, and with some link to make', async () => {
        const share = async (more: object) => {
            api.me.mockResolvedValue({ ...ADA_ME, ...more });
            await store.refresh();

            return store.canShare();
        };

        await expect(share({})).resolves.toBe(true);
        await expect(share({ permissions: ['use'] })).resolves.toBe(false);
        await expect(share({ limits: { maxFile: null, maxLinks: 0 } })).resolves.toBe(false);
    });

    it('should keep what it knows when the network fails for a moment', async () => {
        api.me.mockResolvedValue(ADA_ME);
        await store.load();
        api.me.mockRejectedValue(new TypeError('fetch failed'));
        await store.refresh();
        expect(store.me()).toStrictEqual(ADA_ME);

        api.me.mockRejectedValue({ status: 401 });
        await store.refresh();
        expect(store.state()).toBe('anonymous');
    });
});
