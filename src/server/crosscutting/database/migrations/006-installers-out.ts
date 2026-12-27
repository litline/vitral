/** They are in the releases of GitHub now. Their blobs are deleted as the ones of any file */
export const INSTALLERS_OUT = [
    'insert into blob_deletions (blob_id) select blob_id from installers on conflict do nothing',
    'drop table installers',
];
