import { Routes, RunGuardsAndResolvers } from '@angular/router';

import { installersResolver } from '@common/resolvers/installers.resolver';
import { sessionResolver } from '@common/resolvers/session.resolver';
import { translationResolver } from '@common/resolvers/translation-resolver';

import { filesResolver, libraryResolver } from './files/files.resolver';
import { Layout } from './layout/layout';
import { sharesResolver } from './shares/shares.resolver';

export const routes: Routes = [
    // For whoever has a link, without a session. What opens them is behind the `#`, which only the browser knows
    {
        path: 's/:id',
        resolve: { translation: translationResolver },
        loadComponent: () => import('./shared/shared').then((c) => c.SharedPage),
    },
    {
        path: 'claims/:id',
        resolve: { translation: translationResolver },
        loadComponent: () => import('./shared/claim-page').then((c) => c.ClaimPage),
    },
    {
        path: '',
        resolve: { translation: translationResolver, session: sessionResolver, installers: installersResolver },
        children: [
            {
                path: '',
                component: Layout,
                children: [
                    ...[
                        { path: '', pathMatch: 'full' as const, data: { place: 'unclassified' } },
                        { path: 'folders/:id' },
                        { path: 'drafts', data: { place: 'drafts' } },
                        { path: 'trash', data: { place: 'trash' } },
                        {
                            path: 'search',
                            data: { place: 'search' },
                            // Opening one of its files does not look for them again
                            runGuardsAndResolvers: ((from, to) =>
                                from.queryParams['q'] !== to.queryParams['q']) satisfies RunGuardsAndResolvers,
                        },
                    ].map((route) => ({
                        ...route,
                        // After the session of the route above
                        resolve: { arrival: filesResolver },
                        loadComponent: () => import('./files/files').then((c) => c.Files),
                    })),
                    {
                        path: 'tags',
                        resolve: { library: libraryResolver },
                        loadComponent: () => import('./tags/tags').then((c) => c.Tags),
                    },
                    {
                        path: 'shares',
                        resolve: { library: libraryResolver, shares: sharesResolver },
                        loadComponent: () => import('./shares/shares').then((c) => c.Shares),
                    },
                    {
                        path: 'transfers',
                        resolve: { library: libraryResolver },
                        loadComponent: () => import('./transfers/transfers').then((c) => c.Transfers),
                    },
                    {
                        path: 'settings',
                        resolve: { library: libraryResolver },
                        loadComponent: () => import('./settings/settings').then((c) => c.Settings),
                    },
                    {
                        path: 'admin',
                        resolve: { library: libraryResolver },
                        loadComponent: () => import('./admin/admin').then((c) => c.Admin),
                    },
                    { path: '**', redirectTo: '' },
                ],
            },
        ],
    },
];
