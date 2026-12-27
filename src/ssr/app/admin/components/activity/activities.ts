import { DatePipe } from '@angular/common';
import { Component, computed, inject, LOCALE_ID, signal } from '@angular/core';

import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';

import { LlAlert } from '@litline/design/alert';
import { LlButton } from '@litline/design/button';
import { LlProgressBar } from '@litline/design/progress-bar';

import { Activity, Limits, Permission } from '@package';

import { formatBytes } from '@common/functions/format-bytes.function';

import { AdminStore } from '../../admin.store';

type Details = Partial<Limits> & {
    title?: string;
    profile?: string;
    accept?: boolean;
    count?: number;
    limit?: number;
    defaultQuota?: number;
    added?: string[];
    removed?: string[];
};

const LIMITS = ['limit', 'defaultQuota', 'quota', 'maxFile', 'maxLinks'] as const;

/** Who changed what, the last first. One year of it */
@Component({
    selector: 'app-activities',
    imports: [DatePipe, LlAlert, LlButton, LlProgressBar, TranslocoPipe],
    templateUrl: './activities.html',
    styleUrl: './activities.scss',
})
export class Activities {
    private readonly locale = inject(LOCALE_ID);
    private readonly store = inject(AdminStore);
    private readonly transloco = inject(TranslocoService);

    private readonly items = signal<Activity[]>([]);
    protected readonly next = signal<number | undefined>(undefined);
    protected readonly state = signal<'loading' | 'ready' | 'error'>('loading');

    /** By days, of whoever is looking */
    protected readonly days = computed(() => {
        const days = new Map<string, { at: string; items: { id: number; at: string; text: string; more: string }[] }>();

        for (const activity of this.items()) {
            const { id, at } = activity;
            const day = new Date(at).toDateString();
            const { items } = days.get(day) ?? days.set(day, { at, items: [] }).get(day)!;

            items.push({ id, at, text: this.tell(activity), more: this.detail(activity) });
        }

        return [...days.values()];
    });

    constructor() {
        void this.load();
    }

    protected async load() {
        this.state.set('loading');

        try {
            const { items, next } = await this.store.activity(this.next());

            this.items.update((before) => [...before, ...items]);
            this.next.set(next);
            this.state.set('ready');
        } catch {
            this.state.set('error');
        }
    }

    private tell({ action, actor, target, details }: Activity) {
        const { accept, count, profile, title } = details as Details;
        const key = action === 'claim.decide' ? `${action}.${accept ? 'accept' : 'reject'}` : action;

        return this.text(`admin.activity.actions.${key}`, {
            actor: actor ? (actor.name ?? this.store.nameOf(actor.id)) : this.text('admin.activity.somebody'),
            target: target ? (target.name ?? this.store.nameOf(target.id)) : '',
            profile: profile ? this.store.titleOf(profile) : '',
            title: title ?? '',
            count: count ?? 0,
        });
    }

    /** What exactly, when the sentence does not say it */
    private detail({ action, details }: Activity) {
        const { added = [], removed = [], ...rest } = details as Details;
        const name = (one: string) =>
            action === 'member.update' ? this.store.titleOf(one) : this.text(`admin.permissions.${one as Permission}`);

        return [
            ...added.map((one) => `+ ${name(one)}`),
            ...removed.map((one) => `− ${name(one)}`),
            ...LIMITS.filter((limit) => rest[limit] !== undefined).map(
                (limit) => `${this.text(`admin.limits.${limit}`)}: ${this.amount(limit, rest[limit]!)}`,
            ),
        ].join(' · ');
    }

    private amount(limit: (typeof LIMITS)[number], value: number | null) {
        if (value === null) {
            return this.text('admin.limits.unsaid');
        }

        return limit === 'maxLinks' ? `${value}` : formatBytes(value, this.locale);
    }

    private text(key: string, params?: Record<string, string | number>) {
        return this.transloco.translate<string>(key, params);
    }
}
