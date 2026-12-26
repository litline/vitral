import { TestBed } from '@angular/core/testing';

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
});
