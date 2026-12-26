import { ComponentFixture, TestBed } from '@angular/core/testing';

/** What a person does in a screen, also in its dialogs, which are out of the component */
export function getScreen(fixture: ComponentFixture<unknown>) {
    const all = <T extends HTMLElement>(selector: string) => [...document.querySelectorAll<T>(selector)];
    const settle = async () => {
        // What the click started
        await new Promise((resolve) => setTimeout(resolve));
        await fixture.whenStable();
        TestBed.tick();
    };
    const button = (text: string) => {
        const named = all('button, a[ll-button]').map((one) => ({
            one,
            name: (one.ariaLabel ?? one.textContent!).trim(),
        }));
        // The dialog is the last one
        const exact = named.filter(({ name }) => name === text);
        const found = (exact.length ? exact : named.filter(({ name }) => name.includes(text))).at(-1)?.one;

        if (!found) {
            throw new Error(`There is no button "${text}"`);
        }

        return found as HTMLButtonElement;
    };
    const field = (label: string) => {
        const { htmlFor } = all<HTMLLabelElement>('label')
            .filter((one) => one.textContent!.includes(label))
            .at(-1)!;

        return document.getElementById(htmlFor) as HTMLInputElement;
    };
    const write = async (label: string, text: string) => {
        const input = field(label);
        input.focus();
        input.value = text;
        input.dispatchEvent(new Event('input', { bubbles: true }));
        await settle();
    };

    return {
        text: () => document.body.textContent!.replace(/\s+/g, ' '),
        all,
        button,
        field,
        settle,
        write,
        press: async (text: string) => {
            button(text).click();
            await settle();
        },
        /** Writes in a field that suggests, and takes the first one */
        pick: async (label: string, text: string) => {
            await write(label, text);
            all('ll-option')[0].click();
            await settle();
        },
    };
}
