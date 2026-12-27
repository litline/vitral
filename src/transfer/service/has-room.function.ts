import { isGuest, isVisitor } from '../protocol/link.type';

/** Of each person, or of everybody with the same link. The browsers open up to 12, and two tabs are normal */
const MAX_PER_USER = 40;
/** Of each one of another application: a tab that uploads, and another one that plays something */
const MAX_PER_VISITOR = 16;
/** Each one can have a part in memory, of 16 MiB */
const MAX_PEERS = 120;
/** Of whoever comes without an account here, together. The rest is always for the people who have one */
const MAX_OUTSIDERS = 80;

const isOutsider = (user: string) => isGuest(user) || isVisitor(user);

/** Whether one more connection of this user fits, with the ones there are */
export function hasRoom(user: string, users: string[]): boolean {
    return (
        users.length < MAX_PEERS &&
        users.filter((other) => other === user).length < (isVisitor(user) ? MAX_PER_VISITOR : MAX_PER_USER) &&
        (!isOutsider(user) || users.filter(isOutsider).length < MAX_OUTSIDERS)
    );
}
