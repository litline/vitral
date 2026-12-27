const PREFIX = 'ServiceAccount:';

/** How Keto calls another application, by its client in Hydra. A person is only its identity */
export const applicationSubject = (clientId: string) => `${PREFIX}${clientId}`;

/** Its client. Nothing when it is a person */
export const clientOf = (subject: string) =>
    subject.startsWith(PREFIX) ? subject.slice(PREFIX.length) : undefined;
