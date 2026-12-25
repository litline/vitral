import { toErrorFields } from './to-error-fields.function';

describe('toErrorFields', () => {
    it('should keep what is thrown without being an error', () => {
        expect(toErrorFields('text')).toStrictEqual({ error_message: 'text' });
        expect(toErrorFields({ a: 1 })).toStrictEqual({ error_message: '{"a":1}' });
    });

    it('should say what another service answered, without the query of the url', () => {
        const response = new Response(null, { status: 502 });
        Object.defineProperty(response, 'url', { value: 'http://service/path?token=secret' });
        const error = Object.assign(new Error('Bad gateway'), { response });

        const fields = toErrorFields(error);

        expect(fields).toMatchObject({ upstream_status: 502, upstream_url: 'http://service/path' });
        expect(JSON.stringify(fields)).not.toContain('secret');
    });

    it('should use the code of a cause without message', () => {
        const cause = Object.assign(new Error(''), { code: 'ECONNREFUSED' });

        expect(toErrorFields(new Error('fetch failed', { cause }))).toMatchObject({ error_cause: 'ECONNREFUSED' });
    });
});
