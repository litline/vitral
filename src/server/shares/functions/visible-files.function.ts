/** `f` can not be shared: a claim was accepted, and nobody has lifted it */
export const BLOCKED = `exists (
    select from claim_files join claims on claims.id = claim_id where file_id = f.id and blocking
)`;

/** Files `f` of `share_files sf` that whoever has the link sees */
export const VISIBLE = `sf.removed_at is null and f.trashed_at is null and not ${BLOCKED}`;

/** A link `s` that opens */
export const OPEN = 's.closed_at is null and (s.expires_at is null or s.expires_at > now())';
