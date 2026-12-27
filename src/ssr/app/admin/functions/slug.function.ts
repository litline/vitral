/** Name in Keto for a new profile, from its title: `Mis amigos` is `mis-amigos`. Different from the ones there are */
export function slug(title: string, taken: readonly string[]) {
    const name =
        title
            .normalize('NFD')
            .replace(/\p{Diacritic}/gu, '')
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '-')
            .replace(/^-+|-+$/g, '')
            .slice(0, 40)
            .replace(/-+$/, '') || 'profile';

    for (let number = 1; ; number++) {
        const candidate = number === 1 ? name : `${name}-${number}`;

        if (!taken.includes(candidate)) {
            return candidate;
        }
    }
}
