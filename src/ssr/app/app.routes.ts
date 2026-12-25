import { Routes } from '@angular/router';

import { translationResolver } from '@common/resolvers/translation-resolver';

export const routes: Routes = [
    {
        path: '',
        resolve: {
            translation: translationResolver,
        },
        children: [
            {
                path: '',
                pathMatch: 'full',
                loadComponent: () => import('./home/home').then((c) => c.Home),
            },
            {
                path: '**',
                redirectTo: '',
            },
        ],
    },
];
