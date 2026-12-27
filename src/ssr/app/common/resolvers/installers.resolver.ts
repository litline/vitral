import { inject } from '@angular/core';
import { ResolveFn } from '@angular/router';

import { InstallersStore } from '../stores/installers.store';

/** Before the first screen, so its place does not appear later */
export const installersResolver: ResolveFn<boolean> = async () => {
    await inject(InstallersStore).load();

    return true;
};
