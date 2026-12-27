import { Response } from 'express';

import { IUser } from '../../people';

import { ICurrentSession } from '../interfaces';

const session = (response: Response) => response.locals['session'] as ICurrentSession;

/** Who is calling. Only after a guard */
export const currentUser = (response: Response): IUser => session(response).user;

/** Who is going to transfer: a permission is only of use in the connections of whoever it was given to */
export const currentActor = (response: Response): string => session(response).actor ?? currentUser(response).id;
