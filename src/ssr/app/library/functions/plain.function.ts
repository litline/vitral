/** To look for something as people write it: without accents nor capital letters */
export const plain = (text: string) =>
    text
        .normalize('NFD')
        .replace(/\p{Diacritic}/gu, '')
        .toLowerCase()
        .trim();
