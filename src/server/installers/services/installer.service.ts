import { inject, injectable } from 'inversify';

import { Installer } from '../../../package';

import { CommonTokens, IEnvironmentService, ILoggerService } from '../../crosscutting/common';

import { parseInstaller, systemOf } from '../functions/parse-installer.function';
import { IInstallerService } from '../interfaces/installer.service.interface';

/** What is used of each release. docs.github.com/rest/releases/releases */
type IRelease = {
    draft: boolean;
    prerelease: boolean;
    assets: { name: string; state: string; size: number; updated_at: string; browser_download_url: string }[];
};

/** GitHub answers 60 times each hour to who does not say who it is */
const FRESH = 10 * 60_000;
const TIMEOUT = 5000;

/**
 * They are in the releases of GitHub (scripts/release-app.mjs). What it said last time is given at once, and asked again
 * behind: only the first one waits. If GitHub does not answer, that is still good
 */
@injectable()
export class InstallerService implements IInstallerService {
    private installers: Installer[] = [];
    private askedAt = -Infinity;
    private asking?: Promise<void>;
    private answered = false;

    constructor(
        @inject(CommonTokens.IEnvironmentService)
        private readonly environment: Pick<IEnvironmentService, 'installersRepository'>,
        @inject(CommonTokens.ILoggerService) private readonly loggerService: ILoggerService,
    ) {}

    public async list() {
        const { installersRepository } = this.environment;

        if (installersRepository && !this.asking && Date.now() - this.askedAt >= FRESH) {
            this.askedAt = Date.now();
            this.asking = this.ask(installersRepository)
                .then((installers) => {
                    this.installers = installers;
                    this.answered = true;
                })
                .catch((error) => this.loggerService.warn('GitHub does not say its installers', { error }))
                .finally(() => (this.asking = undefined));
        }

        if (!this.answered) {
            await this.asking;
        }

        return this.installers;
    }

    private async ask(repository: string) {
        const response = await fetch(`https://api.github.com/repos/${repository}/releases?per_page=30`, {
            headers: { accept: 'application/vnd.github+json', 'user-agent': 'vitral' },
            signal: AbortSignal.timeout(TIMEOUT),
        });

        if (!response.ok) {
            throw new Error(`GitHub: ${response.status}`);
        }

        const last = new Map<Installer['format'], Installer>();

        for (const { draft, prerelease, assets } of (await response.json()) as IRelease[]) {
            for (const { name, state, size, updated_at, browser_download_url } of assets) {
                const known = parseInstaller(name);

                if (!known || draft || prerelease || state !== 'uploaded') {
                    continue;
                }

                const { format, version } = known;
                const before = last.get(format);

                // A release only has the ones of the systems that were built with it
                if (!before || version.localeCompare(before.version, 'en', { numeric: true }) > 0) {
                    last.set(format, {
                        name,
                        format,
                        version,
                        size,
                        system: systemOf(format),
                        publishedAt: updated_at,
                        url: browser_download_url,
                    });
                }
            }
        }

        return [...last.values()];
    }
}
