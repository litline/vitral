/** How long the browser can use a permission. When it is over, it asks for another one and goes on */
const HOURS = 1;

export const grantExpiration = () => Math.floor(Date.now() / 1000) + HOURS * 60 * 60;
