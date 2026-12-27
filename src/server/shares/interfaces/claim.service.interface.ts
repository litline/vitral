import { Claim, ClaimCreate, ClaimDecision, ClaimReceipt, ClaimStatus } from '../../../package';

/** What a claim was about */
export interface IClaimedLink {
    owner: string;
    title: string;
}

export interface IClaimService {
    /** Without the password: whoever claims may not have it */
    create(shareId: string, claim: ClaimCreate): Promise<ClaimReceipt>;
    /** For whoever sent it */
    status(id: string, key: string): Promise<ClaimStatus>;
    list(): Promise<Claim[]>;
    /** How many wait for an answer */
    pending(): Promise<number>;
    /** Accepting it closes the link, and its files can not be shared again */
    decide(id: string, decision: ClaimDecision): Promise<IClaimedLink>;
    /** Its files can be shared again */
    unblock(id: string): Promise<IClaimedLink>;
    /** Forgets who claimed, some time after the answer */
    clean(): Promise<void>;
}
