import { Component, input } from '@angular/core';

import { S84_TOOLBAR } from '@xutyxd/shell-84/toolbar';

import { LanguageSwitch } from '../language-switch/language-switch';
import { ThemeToggle } from '../theme-toggle/theme-toggle';

/** Top bar of every screen: brand, silkscreen code of the area, its links, language and scheme */
@Component({
    selector: 'app-header',
    imports: [...S84_TOOLBAR, LanguageSwitch, ThemeToggle],
    templateUrl: './app-header.html',
    styleUrl: './app-header.scss',
})
export class AppHeader {
    /** Silkscreen code of the area (`SYS.04 // CONSOLE`) */
    public readonly system = input.required<string>();
    public readonly maxWidth = input('1040px');
}
