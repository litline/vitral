import { Response } from 'express';

import { IUser } from '../../people';

import { ICurrentSession } from '../interfaces';

/** Who is calling. Only after a guard */
export const currentUser = (response: Response): IUser => (response.locals['session'] as ICurrentSession).user;
