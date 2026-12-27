export interface IVitralApiClientOptions {
    /** Session cookie of the user, only when calling from a server. Browsers send it by themselves */
    cookie?: string;
    /** For another application, from its server: gives a token of Hydra for Vitral. It is asked before each call */
    token?: () => Promise<string> | string;
}
