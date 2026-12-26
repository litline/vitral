import { inject, LOCALE_ID, Pipe, PipeTransform } from '@angular/core';

import { formatBytes } from '../functions/format-bytes.function';

@Pipe({ name: 'bytes' })
export class BytesPipe implements PipeTransform {
    private readonly locale = inject(LOCALE_ID);

    public transform(bytes: number): string {
        return formatBytes(bytes, this.locale);
    }
}
