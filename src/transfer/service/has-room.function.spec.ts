import { guestOf, visitorOf } from '../protocol/link.type';

import { hasRoom } from './has-room.function';

const many = (count: number, user: string) => Array.from({ length: count }, () => user);
const [first, second, third] = ['1', '2', '3'].map(guestOf);

describe('hasRoom', () => {
    it('should limit each person, and each link among all its visitors', () => {
        expect(hasRoom('ada', many(39, 'ada'))).toBe(true);
        expect(hasRoom('ada', many(40, 'ada'))).toBe(false);
        expect(hasRoom(first, many(40, first))).toBe(false);
        expect(hasRoom(second, many(40, first))).toBe(true);
    });

    it('should always keep room for who has an account', () => {
        const links = [...many(40, first), ...many(40, second)];

        expect(hasRoom(third, links)).toBe(false);
        expect(hasRoom('ada', links)).toBe(true);
        expect(hasRoom('ada', [...links, ...many(40, 'bob')])).toBe(false);
    });

    it('should give the ones of another application less, and the same room as the links', () => {
        const [ana, luis] = ['ana', 'luis'].map((person) => visitorOf('surco', person));

        expect(hasRoom(ana, many(15, ana))).toBe(true);
        expect(hasRoom(ana, many(16, ana))).toBe(false);
        expect(hasRoom(luis, many(16, ana))).toBe(true);
        expect(hasRoom(ana, [...many(40, first), ...many(40, luis)])).toBe(false);
    });
});
