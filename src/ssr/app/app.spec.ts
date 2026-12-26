import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';

import { provideAppTesting } from '@mocks/app-testing.mock';

import { FeedbackService } from '@common/services/feedback.service';

import { App } from './app';
import { TransfersStore } from './transfers/transfers.store';

describe('App', () => {
    it('should say where a download of the app is, and open its folder', async () => {
        TestBed.configureTestingModule({ providers: provideAppTesting() });
        const fixture = TestBed.createComponent(App);
        const transfers = TestBed.inject(TransfersStore);
        const done = vi.spyOn(TestBed.inject(FeedbackService), 'done').mockReturnValue();
        const reveal = vi.fn();
        vi.spyOn(transfers, 'app', 'get').mockReturnValue(Promise.resolve({ reveal }) as unknown as typeof transfers.app);

        expect(fixture.componentInstance).toBeInstanceOf(App);
        transfers.saved.next({ id: 'd1', name: 'a.txt' });
        expect(done).toHaveBeenCalledWith('transfers.saved', { name: 'a.txt' }, expect.any(Function), 'transfers.reveal');
        done.mock.lastCall![2]();
        await vi.waitFor(() => expect(reveal).toHaveBeenCalledWith('d1'));
    });

    it('should say that a transfer needs the user, except where it is seen', async () => {
        TestBed.configureTestingModule({ providers: provideAppTesting() });
        const needed = signal(0);
        Object.assign(TestBed.inject(TransfersStore), { needed });
        const done = vi.spyOn(TestBed.inject(FeedbackService), 'done').mockReturnValue();
        const router = TestBed.inject(Router);
        const navigate = vi.spyOn(router, 'navigate').mockResolvedValue(true);
        const url = vi.spyOn(router, 'url', 'get').mockReturnValue('/tags');
        TestBed.createComponent(App);

        needed.set(1);
        TestBed.tick();
        expect(done).toHaveBeenCalledExactlyOnceWith('transfers.needed', {}, expect.any(Function), 'transfers.see');
        done.mock.lastCall![2]();
        expect(navigate).toHaveBeenCalledWith(['/transfers']);

        url.mockReturnValue('/transfers');
        needed.set(2);
        TestBed.tick();
        expect(done).toHaveBeenCalledTimes(1);
    });
});
