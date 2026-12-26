/** Gives something to the user as any other download */
export function giveFile(data: Blob, name: string) {
    const link = document.createElement('a');
    const url = URL.createObjectURL(data);

    link.href = url;
    link.download = name;
    document.body.append(link);
    link.click();
    link.remove();
    // Copying a big one takes minutes, and the page does not know when it ends
    setTimeout(() => URL.revokeObjectURL(url), 60 * 60_000);
}
