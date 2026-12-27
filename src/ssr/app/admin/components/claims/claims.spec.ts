import { TestBed } from '@angular/core/testing';

import { LlDialog } from '@litline/design/dialog';

import { ADA_ME, getApi } from '@mocks/api.mock';
import { provideAppTesting } from '@mocks/app-testing.mock';
import { getScreen } from '@mocks/screen.mock';

import { Claim } from '@package';
import { SessionStore } from '@common/stores/session.store';

import { Admin } from '../../admin';
import { BIA } from '../../bia.token';

const claim: Claim = {
    id: 'claim',
    state: 'open',
    reason: 'copyright',
    createdAt: '2026-12-25T10:00:00.000Z',
    name: 'Eve',
    email: 'eve@example.com',
    work: 'Song',
    text: 'It is mine',
    blocking: false,
    claimed: [],
    share: { id: 'link', title: 'Ariete', owner: 'Bob', files: ['1.mp3', '2.mp3'], count: 2, closed: false },
};
describe('Claims', () => {
    let api: ReturnType<typeof getApi>;

    const render = async (tab?: string) => {
        const bia = { applications: { members: async () => [] } };
        TestBed.configureTestingModule({
            providers: [...provideAppTesting(api), { provide: BIA, useValue: () => bia }],
        });
        await TestBed.inject(SessionStore).load();
        const fixture = TestBed.createComponent(Admin);
        document.body.append(fixture.nativeElement);
        const screen = getScreen(fixture);
        await screen.settle();
        await screen.settle();

        if (tab) {
            await screen.press(tab);
        }

        return screen;
    };

    beforeEach(() => {
        api = getApi();
        api.me.mockResolvedValue({ ...ADA_ME, pendingClaims: 1 });
        api.admin.people.mockResolvedValue([]);
        api.admin.storage.mockResolvedValue({ limit: 10, defaultQuota: 5, used: 1, maxFile: null, maxLinks: null });
        api.admin.access.mockResolvedValue({ application: 'vitral', profiles: [], others: [] });
        api.admin.claims.mockResolvedValue([claim]);
        [api.admin.decideClaim, api.admin.unblockClaim].forEach((call) => call.mockResolvedValue());
    });
    afterEach(() => {
        TestBed.inject(LlDialog).closeAll();
        document.body.replaceChildren();
    });

    it('should show what is claimed, and close the link only with a reason', async () => {
        const screen = await render('Reclamaciones (1)');
        expect(screen.text()).toMatch(/Ariete.*It is mine.*Eve.*Song.*Todo el enlace ?1.mp3, 2.mp3.*Bob/);

        await screen.press('Cerrar el enlace');
        expect(screen.button('Cerrar el enlace').disabled).toBe(true);
        await screen.write('Motivo', 'Es suya');
        api.admin.claims.mockResolvedValue([{ ...claim, state: 'accepted', answer: 'Es suya', blocking: true }]);
        await screen.press('Cerrar el enlace');
        expect(api.admin.decideClaim).toHaveBeenCalledWith('claim', { accept: true, answer: 'Es suya' });
        expect(screen.text()).toContain('Es suya');

        await screen.press('Dejar que se compartan');
        await screen.press('Dejar');
        expect(api.admin.unblockClaim).toHaveBeenCalledWith('claim');
    });

    it('should say that somebody else was faster', async () => {
        api.admin.decideClaim.mockRejectedValue({ code: 'CLAIM_DECIDED' });
        const screen = await render('Reclamaciones');
        await screen.press('Rechazar');
        await screen.write('Motivo', 'No');
        await screen.press('Rechazar');

        expect(screen.text()).toContain('Alguien ya la había respondido');
    });

    it('should only show them to who can not decide', async () => {
        api.me.mockResolvedValue({ ...ADA_ME, permissions: ['use', 'claims:view'] });
        const screen = await render();

        expect(screen.text()).toContain('Ariete');
        expect(screen.text()).not.toContain('Personas');
        expect(screen.all('app-claims button')).toHaveLength(0);
        expect(api.admin.people).not.toHaveBeenCalled();
    });
});
