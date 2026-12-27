import { Person } from '@package';

/** Someone who can enter, or could: `person` is missing until it enters for the first time */
export interface IMember {
    id: string;
    name: string;
    profiles: string[];
    person?: Person;
    /** Its client in Hydra, when it is not a person but another application */
    application?: string;
}
