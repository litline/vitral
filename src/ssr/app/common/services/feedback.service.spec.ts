import { TestBed } from '@angular/core/testing';

import { LlSnackBar } from '@litline/design/snackbar';

import { getApi } from '@mocks/api.mock';
import { provideAppTesting } from '@mocks/app-testing.mock';

import { FeedbackService } from './feedback.service';

describe('FeedbackService', () => {
    const texts = () => document.querySelectorAll('.ll-snack-bar');
    const close = () => document.querySelector<HTMLButtonElement>('.ll-snack-bar button[ll-icon-button]');

    it.each([
        ['an error', (feedback: FeedbackService) => feedback.refuse('error'), 5000],
        ['what has begun', (feedback: FeedbackService) => feedback.started('error', {}, () => {}, 'undo'), 4000],
        ['what can be undone', (feedback: FeedbackService) => feedback.done('error', {}, () => {}), 10_000],
    ])('should take %s off by itself, or when it is closed', (_, tell, time) => {
        vi.useFakeTimers();
        TestBed.configureTestingModule({ providers: provideAppTesting(getApi()) });
        const feedback = TestBed.inject(FeedbackService);

        tell(feedback);
        vi.advanceTimersByTime(time - 1);
        expect(texts()).toHaveLength(1);
        vi.advanceTimersByTime(1);
        expect(texts()).toHaveLength(0);

        tell(feedback);
        TestBed.tick();
        close()!.click();
        expect(texts()).toHaveLength(0);
        TestBed.inject(LlSnackBar).dismiss();
        vi.useRealTimers();
    });
});
