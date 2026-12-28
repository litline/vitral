import { FILES } from './001-files';
import { TAGS } from './002-tags';
import { METADATA } from './003-metadata';
import { HUES } from './004-hues';
import { INSTALLERS } from './005-installers';
import { INSTALLERS_OUT } from './006-installers-out';
import { AUTOMATIC_HUES } from './007-automatic-hues';
import { SHARES } from './008-shares';
import { SHARE_NEWS } from './009-share-news';
import { PROFILES } from './010-profiles';
import { APPLICATIONS } from './011-applications';
import { MANY_FILES } from './012-many-files';

/** In order. The version of each one is its position */
export const MIGRATIONS = [
    FILES,
    TAGS,
    METADATA,
    HUES,
    INSTALLERS,
    INSTALLERS_OUT,
    AUTOMATIC_HUES,
    SHARES,
    SHARE_NEWS,
    PROFILES,
    APPLICATIONS,
    MANY_FILES,
];
