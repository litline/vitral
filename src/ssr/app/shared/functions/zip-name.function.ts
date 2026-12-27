/** Browsers change by themselves what their system does not take, except the slashes, which some cut */
export const zipName = (title: string) => `${title.replace(/[/\\]/g, '-')}.zip`;
