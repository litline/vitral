export interface IEnvironmentService {
    /** Port the server listens on */
    readonly serverPort: string;
    /** URL the server reaches itself with while rendering (SSR) */
    readonly ssrUrl: string;
    /** URL users open in the browser */
    readonly publicUrl: string;
    /** Origins of other frontends that can call the API from the browser */
    readonly allowedOrigins: string[];
    /** Least important level that is written: info, warn or error. */
    readonly logLevel: string;
    /** `json` for whatever collects the logs, `text` for a terminal */
    readonly logFormat: string;
    /** Port only the transfer service can reach */
    readonly internalPort: string;
    readonly databaseUrl: string;
    /** Hydra */
    readonly oauthIssuerUrl: string;
    readonly oauthClientId: string;
    readonly oauthClientSecret: string;
    readonly ketoReadUrl: string;
    /** Object of the namespace `Application` with our permissions */
    readonly ketoApplication: string;
    /** URL of Bia in the browser. Without it, permissions can only be seen */
    readonly authUrl?: string;
    readonly blockIoUrl: string;
    readonly blockIoToken?: string;
    /** Shared with the transfer service: signs what it can do, and opens the internal port */
    readonly transferSecret: string;
    /** They tell each side the address it has outside */
    readonly stunUrls: string[];
    /** `owner/name` in GitHub: the installers of the app are in its releases. Without it, nobody hears about the app */
    readonly installersRepository?: string;
    /** Bytes each person can keep, until another limit is set in the administration */
    readonly defaultQuota: number;
    /** Bytes everybody together can keep, the same way */
    readonly storageLimit: number;
    /** Release that runs. Only the image has it */
    readonly appVersion?: string;
    /** Commit the image was built from */
    readonly appRevision?: string;
}
