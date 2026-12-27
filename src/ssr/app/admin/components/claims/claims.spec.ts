import { TestBed } from '@angular/core/testing';

import { LlDialog } from '@litline/design/dialog';

import { ADA_ME, getApi } from '@mocks/api.mock';
import { provideAppTesting } from '@mocks/app-testing.mock';
import { getScreen } from '@mocks/screen.mock';

import { Claim, Person } from '@package';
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
const person: Person = {
    id: 'bob',
    name: 'Bob',
    quota: null,
    used: 1,
    files: 1,
    lastSeenAt: '2026-12-25T10:00:00.000Z',
    canShare: true,
    shares: 2,
};

describe('Sharing in Administration', () => {
    let api: ReturnType<typeof getApi>;

    const render = async (tab?: string) => {
        const bia = { me: { get: async () => ({ admin: false }) } };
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
        api.admin.people.mockResolvedValue([person]);
        api.admin.storage.mockResolvedValue({ limit: 10, defaultQuota: 5, used: 1 });
        api.admin.access.mockResolvedValue({ application: 'vitral', permissions: [] });
        api.admin.claims.mockResolvedValue([claim]);
        [api.admin.decideClaim, api.admin.unblockClaim, api.admin.setSharing].forEach((call) =>
            call.mockResolvedValue(),
        );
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

    it('should ask before closing the links of someone', async () => {
        const screen = await render();
        const toggle = () => screen.all('ll-slide-toggle button, ll-slide-toggle input')[0];
        toggle().click();
        await screen.settle();
        expect(screen.text()).toContain('Se cerrarán los enlaces de Bob');
        await screen.press('Cancelar');
        expect(api.admin.setSharing).not.toHaveBeenCalled();

        toggle().click();
        await screen.settle();
        await screen.press('Quitar');
        expect(api.admin.setSharing).toHaveBeenCalledWith('bob', false);
    });
});
