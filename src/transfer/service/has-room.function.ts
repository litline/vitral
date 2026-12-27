import { isGuest } from '../protocol/link.type';

/** Of each person, or of everybody with the same link. The browsers open up to 12, and two tabs are normal */
const MAX_PER_USER = 40;
/** Each one can have a part in memory, of 16 MiB */
const MAX_PEERS = 120;
/** Of whoever comes with a link, together. The rest is always for the people with an account */
const MAX_GUESTS = 80;

/** Whether one more connection of this user fits, with the ones there are */
export function hasRoom(user: string, users: string[]): boolean {
    return (
        users.length < MAX_PEERS &&
        users.filter((other) => other === user).length < MAX_PER_USER &&
        (!isGuest(user) || users.filter(isGuest).length < MAX_GUESTS)
    );
}
