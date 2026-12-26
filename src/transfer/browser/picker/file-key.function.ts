export interface IFileFacts {
    path: string;
    name: string;
    size: number;
    /** Milliseconds */
    modifiedAt: number;
}

/** What makes a file the same one. The server looks at the same things */
export const fileKey = ({ path, name, size, modifiedAt }: IFileFacts) =>
    JSON.stringify([path, name, size, modifiedAt]);

export const factsOf = ({ file, path }: { file: File; path: string }): IFileFacts => ({
    path,
    name: file.name,
    size: file.size,
    modifiedAt: file.lastModified,
});
