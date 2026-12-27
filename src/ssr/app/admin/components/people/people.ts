import { DatePipe } from '@angular/common';
import { Component, inject } from '@angular/core';

import { TranslocoPipe } from '@jsverse/transloco';

import { LlAlert } from '@litline/design/alert';
import { LlIconButton } from '@litline/design/button';
import { LlDialog } from '@litline/design/dialog';
import { LlIcon } from '@litline/design/icon';
import { LL_TABLE } from '@litline/design/table';

import { BytesPipe } from '@common/pipes/bytes.pipe';
import { SessionStore } from '@common/stores/session.store';

import { AdminStore } from '../../admin.store';
import { IMember } from '../../interfaces/member.interface';
import { PersonDialog } from '../person-dialog/person-dialog';
import { PersonPicker } from '../person-picker/person-picker';

/** Everybody who uses Vitral, or could. Each one has its card */
@Component({
    selector: 'app-people',
    imports: [...LL_TABLE, BytesPipe, DatePipe, LlAlert, LlIcon, LlIconButton, PersonPicker, TranslocoPipe],
    templateUrl: './people.html',
    styleUrl: './people.scss',
})
export class People {
    private readonly dialog = inject(LlDialog);

    protected readonly session = inject(SessionStore);
    protected readonly store = inject(AdminStore);
    protected readonly columns = ['name', 'profiles', 'used', 'links', 'seen', 'actions'];
    protected readonly trackById = (_: number, { id }: IMember) => id;

    protected open(member: IMember) {
        // It says what it can do with the store of this screen
        this.dialog.open(PersonDialog, {
            variant: 'drawer',
            data: { member, store: this.store },
        });
    }

    /** Someone who already had something is opened as it is */
    protected add({ id, name }: { id: string; name?: string }) {
        this.open(this.store.members().find((member) => member.id === id) ?? { id, name: name ?? id, profiles: [] });
    }

    protected titles({ profiles }: IMember) {
        return profiles.map((name) => this.store.titleOf(name)).join(', ');
    }
}
