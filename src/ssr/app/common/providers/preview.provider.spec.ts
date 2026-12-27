import { DOCUMENT } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { provideAppTesting } from '@mocks/app-testing.mock';

import { APP_LANGUAGE } from '../i18n/language.provider';

import { providePreview } from './preview.provider';

describe('providePreview', () => {
    afterEach(() => {
        vi.unstubAllEnvs();
        document.head.querySelectorAll('meta[property], meta[name=description]').forEach((meta) => meta.remove());
    });

    it.each([
        ['es', 'es_ES', 'Vitral: tus ficheros, en su sitio'],
        ['en', 'en_US', 'Vitral: your files, in their place'],
    ])('should describe the link in %s, with complete addresses', async (language, locale, title) => {
        vi.stubEnv('PUBLIC_URL', 'https://vitral.test');
        TestBed.configureTestingModule({
            providers: [provideAppTesting(), { provide: APP_LANGUAGE, useValue: language }, providePreview()],
        });
        const { head } = TestBed.inject(DOCUMENT);
        const content = (property: string) => head.querySelector<HTMLMetaElement>(`[property="${property}"]`)?.content;

        await vi.waitFor(() => expect(content('og:title')).toBe(title));
        expect(content('og:url')).toBe('https://vitral.test/');
        expect(content('og:image')).toBe(`https://vitral.test/social-${language}.png`);
        expect(content('og:locale')).toBe(locale);
        expect(head.querySelector<HTMLMetaElement>('[name=description]')?.content).toBe(content('og:description'));
    });
});
