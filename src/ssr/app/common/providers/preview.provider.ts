import { EnvironmentProviders, inject, provideAppInitializer } from '@angular/core';
import { Meta } from '@angular/platform-browser';

import { TranslocoService } from '@jsverse/transloco';
import { firstValueFrom } from 'rxjs';

import { EnvironmentService } from '../../../../server/crosscutting/common/services/environment.service';

import { APP_LANGUAGE } from '../i18n/language.provider';

const LOCALES = { es: 'es_ES', en: 'en_US' };

/**
 * What a chat shows when somebody sends a link. Only for the server: chats do not run the page. The tags are already in
 * `index.html`, but they need the language, and complete addresses. It is the same for every screen: whoever reads it has
 * not entered
 */
export function providePreview(): EnvironmentProviders {
    return provideAppInitializer(async () => {
        const language = inject(APP_LANGUAGE);
        const meta = inject(Meta);
        const transloco = inject(TranslocoService);
        const { publicUrl } = new EnvironmentService();

        await firstValueFrom(transloco.load(language));
        const title = transloco.translate('preview.title', {}, language);
        const description = transloco.translate('preview.text', {}, language);

        meta.updateTag({ name: 'description', content: description });
        Object.entries({
            'og:title': title,
            'og:description': description,
            'og:url': new URL('/', publicUrl).href,
            'og:image': new URL(`/social-${language}.png`, publicUrl).href,
            'og:image:alt': title,
            'og:locale': LOCALES[language],
        }).forEach(([property, content]) => meta.updateTag({ property, content }));
    });
}
