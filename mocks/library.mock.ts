import { Folder, Library, RuleItem, Tag, VitralFile } from '@package';

export const PHOTO: Tag = { id: 1, name: 'foto', hue: 'blue', files: 2 };
export const TRAVEL: Tag = { id: 2, name: 'viaje', hue: 'red', files: 1 };
export const WORK: Tag = { id: 3, name: 'trabajo', hue: 'yellow', files: 0 };

export const getFolder = (id: string, name: string, all: RuleItem[][], more: Partial<Folder> = {}): Folder => ({
    id,
    name,
    parentId: null,
    rule: { all: all.map((any) => ({ any })), none: [] },
    files: 1,
    ...more,
});

export const PHOTOS = getFolder('photos', 'Fotos', [[{ tag: 1 }]]);
export const TRIPS = getFolder('trips', 'Viajes', [[{ tag: 2 }]], { parentId: 'photos' });

export const getLibrary = (folders: Folder[] = [PHOTOS, TRIPS]): Library => ({
    folders,
    unclassified: 1,
    drafts: 3,
    trash: 4,
});

export const getFile = (id: string, more: Partial<VitralFile> = {}): VitralFile => ({
    id,
    name: `${id}.pdf`,
    size: 48_200_000,
    type: '',
    createdAt: '2026-12-25T10:00:00.000Z',
    description: '',
    tagIds: [],
    ready: true,
    path: '',
    metadata: {},
    hasLocation: false,
    ...more,
});
