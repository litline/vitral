import { IncomingHttpHeaders } from 'node:http';

/** The token of an application. An empty one is also a token, and a wrong one: nobody enters with something else */
export const readBearer = ({ authorization }: IncomingHttpHeaders): string | undefined =>
    /^Bearer(?: +(.*))?$/i.exec(authorization ?? '')?.slice(1).map((token = '') => token.trim())[0];
