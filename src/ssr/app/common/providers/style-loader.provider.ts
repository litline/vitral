import { _CdkPrivateStyleLoader } from '@angular/cdk/private';
import { Injectable, Provider, Type } from '@angular/core';

const known = new WeakSet<Type<unknown>>();
let count = 0;

/**
 * Lucernario loads the styles of its dialogs, snackbars, buttons and drop areas with empty components. Angular takes
 * them for the same one, because it does not look at the styles, and only loads those of the first: a dialog opened
 * after any button had no background. This gives each one its own identifier.
 *
 * To be removed when Lucernario tells them apart, as the CDK does, with an attribute in `host`
 */
@Injectable()
export class StyleLoader extends _CdkPrivateStyleLoader {
    public override load(loader: Type<unknown>) {
        const { ɵcmp: definition } = loader as { ɵcmp?: { id: string } };

        if (definition && !known.has(loader)) {
            known.add(loader);
            definition.id += `-${count++}`;
        }

        super.load(loader);
    }
}

export function provideStyleLoader(): Provider {
    return { provide: _CdkPrivateStyleLoader, useClass: StyleLoader };
}
