import { Routes } from '@angular/router';

import { sessionResolver } from '@common/resolvers/session.resolver';
import { translationResolver } from '@common/resolvers/translation-resolver';

import { filesResolver, libraryResolver } from './files/files.resolver';
import { Layout } from './layout/layout';

export const routes: Routes = [
    {
        path: '',
        resolve: { translation: translationResolver, session: sessionResolver },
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
                            runGuardsAndResolvers: 'paramsOrQueryParamsChange' as const,
                        },
                    ].map((route) => ({
                        ...route,
                        // After the session of the route above
                        resolve: { files: filesResolver },
                        loadComponent: () => import('./files/files').then((c) => c.Files),
                    })),
                    {
                        path: 'tags',
                        resolve: { library: libraryResolver },
                        loadComponent: () => import('./tags/tags').then((c) => c.Tags),
                    },
                    {
                        path: 'admin',
                        loadComponent: () => import('./admin/admin').then((c) => c.Admin),
                    },
                    { path: '**', redirectTo: '' },
                ],
            },
        ],
    },
];
