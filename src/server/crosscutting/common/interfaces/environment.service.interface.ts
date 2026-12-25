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
    /** Release that runs. Only the image has it */
    readonly appVersion?: string;
    /** Commit the image was built from */
    readonly appRevision?: string;
}
