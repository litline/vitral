import { FILES } from './001-files';
import { TAGS } from './002-tags';
import { METADATA } from './003-metadata';
import { HUES } from './004-hues';
import { INSTALLERS } from './005-installers';

/** In order. The version of each one is its position */
export const MIGRATIONS = [FILES, TAGS, METADATA, HUES, INSTALLERS];
