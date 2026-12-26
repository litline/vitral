import { TestBed } from '@angular/core/testing';

import { LcDialog } from '@xutyxd/lucernario/dialog';
import { of } from 'rxjs';

import { ADA_ME, getApi } from '@mocks/api.mock';
import { provideAppTesting } from '@mocks/app-testing.mock';

import { Upload, VitralFile } from '@package';
import { SessionStore } from '@common/stores/session.store';

import { TransfersStore } from '../transfers/transfers.store';

import { Files } from './files';
import { filesResolver } from './files.resolver';
import { FilesStore } from './files.store';

const file = (id: string): VitralFile => ({
    id,
    name: `${id}.pdf`,
    size: 48_200_000,
    type: '',
    createdAt: '2026-12-25T10:00:00.000Z',
});

describe('Files', () => {
    const api = getApi();

    const render = async () => {
        TestBed.configureTestingModule({ providers: provideAppTesting(api) });
        await TestBed.inject(SessionStore).load();
        await TestBed.runInInjectionContext(() => filesResolver({} as never, {} as never));
        const fixture = TestBed.createComponent(Files);
        await fixture.whenStable();
        const element = fixture.nativeElement as HTMLElement;

        return {
            element,
            press: async (text: string) => {
                [...element.querySelectorAll('button')]
                    .find((button) => (button.ariaLabel ?? button.textContent!).includes(text))!
                    .click();
                // What the button started
                await new Promise((resolve) => setTimeout(resolve));
                await fixture.whenStable();
            },
            stable: () => fixture.whenStable(),
        };
    };

    beforeEach(() => {
        api.me.mockResolvedValue(ADA_ME);
        api.files.list.mockResolvedValue({ data: [file('a')], next: 'a' });
        api.uploads.list.mockResolvedValue([]);
    });

    it('should show the files and the space, and more files when asked', async () => {
        const { element, press } = await render();
        expect(element.textContent).toContain('a.pdf');
        expect(element.textContent).toContain('48,2 MB');
        expect(element.querySelector('lc-meter')!.textContent).toContain('5 GB de 20 GB');
        expect(element.querySelectorAll('.lc-meter__segment--lit')).toHaveLength(6);

        api.files.list.mockResolvedValue({ data: [file('a'), file('b')] });
        await press('Ver más');

        expect(api.files.list).toHaveBeenLastCalledWith({ after: 'a' });
        expect(element.querySelectorAll('tr[lc-row]')).toHaveLength(2);
        expect(element.textContent).not.toContain('Ver más');
    });

    it('should delete only after asking', async () => {
        api.files.delete.mockResolvedValue();
        const { element, press } = await render();
        const confirm = vi.spyOn(TestBed.inject(LcDialog), 'confirm').mockReturnValue(of(false));

        await press('Borrar a.pdf');
        expect(confirm.mock.calls[0][0].message).toContain('«a.pdf»');
        expect(api.files.delete).not.toHaveBeenCalled();

        confirm.mockReturnValue(of(true));
        await press('Borrar a.pdf');
        expect(api.files.delete).toHaveBeenCalledWith('a');
        expect(element.textContent).toContain('Aún no hay ficheros');
    });

    it('should keep the file when it can not be deleted', async () => {
        api.files.delete.mockRejectedValue(new Error('down'));
        const { element, press } = await render();
        vi.spyOn(TestBed.inject(LcDialog), 'confirm').mockReturnValue(of(true));
        await press('Borrar a.pdf');

        expect(element.textContent).toContain('a.pdf');
        expect(document.body.textContent).toContain('No se ha podido hacer');
    });

    it('should show a file that has just been uploaded, once', async () => {
        const { element, stable } = await render();
        const { uploaded } = TestBed.inject(TransfersStore);
        uploaded.next(file('new'));
        uploaded.next(file('new'));
        await stable();

        const names = [...element.querySelectorAll('.files__name')].map((name) => name.textContent);
        expect(names).toStrictEqual([expect.stringContaining('new.pdf'), expect.stringContaining('a.pdf')]);
        expect(api.me).toHaveBeenCalledTimes(3);
    });

    it('should offer to go on with what another visit left, or to forget it', async () => {
        api.uploads.list.mockResolvedValue([{ id: 'half', name: 'half.mkv' } as Upload]);
        api.uploads.cancel.mockResolvedValue();
        const { element, press } = await render();
        expect(element.textContent).toContain('half.mkv');

        await press('Descartar');
        expect(api.uploads.cancel).toHaveBeenCalledWith('half');
        expect(element.textContent).not.toContain('half.mkv');
    });

    it('should upload what is chosen or dropped, and download', async () => {
        const { element, press } = await render();
        const transfers = TestBed.inject(TransfersStore);
        const upload = vi.spyOn(transfers, 'upload').mockReturnValue();
        const download = vi.spyOn(transfers, 'download').mockReturnValue();
        const chosen = new File(['a'], 'a.txt');
        const input = element.querySelector<HTMLInputElement>('input[type=file]')!;
        Object.defineProperty(input, 'files', { value: [chosen] });
        input.dispatchEvent(new Event('change'));

        expect(upload).toHaveBeenCalledWith([chosen]);
        await press('Descargar a.pdf');
        expect(download).toHaveBeenCalledWith(file('a'));
    });

    it('should not ask for the files of whoever can not enter', async () => {
        api.me.mockRejectedValue({ status: 401 });
        await render();

        expect(api.files.list).not.toHaveBeenCalled();
        expect(TestBed.inject(FilesStore).files()).toStrictEqual([]);
    });
});
