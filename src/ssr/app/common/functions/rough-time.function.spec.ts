import { roughTime } from './rough-time.function';

describe('roughTime', () => {
    it('should say it as people do', () => {
        expect([0.2, 60, 61, 3600, 3900].map(roughTime)).toStrictEqual(['1 min', '1 min', '2 min', '1 h', '1 h 5 min']);
    });
});
