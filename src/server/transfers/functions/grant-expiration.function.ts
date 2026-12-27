import { isVisitor } from '../../../transfer/protocol/link.type';

/** How long the browser can use a permission. When it is over, it asks for another one and goes on */
const MINUTES = 60;
/** Its application may take the access away, and this is what it takes to be noticed. The same as with a link */
const VISITOR_MINUTES = 5;

export const grantExpiration = (user: string) =>
    Math.floor(Date.now() / 1000) + (isVisitor(user) ? VISITOR_MINUTES : MINUTES) * 60;
