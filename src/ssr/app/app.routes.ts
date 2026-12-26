import { Routes } from '@angular/router';

import { sessionResolver } from '@common/resolvers/session.resolver';
import { translationResolver } from '@common/resolvers/translation-resolver';

import { filesResolver } from './files/files.resolver';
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
                    {
                        path: '',
                        pathMatch: 'full',
                        // After the session of the route above
                        resolve: { files: filesResolver },
                        loadComponent: () => import('./files/files').then((c) => c.Files),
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
