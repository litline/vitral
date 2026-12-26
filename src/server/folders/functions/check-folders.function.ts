import { RuleFolder } from '../../../rules/rule-folder.type';
import { namedFolders, ruleItems } from '../../../rules/named-folders.function';

/** Conditions of one folder with everything it names. Each one is written again wherever it is named */
const MAX_LENGTH = 500;

export type FolderProblem = 'FOLDER_CYCLE' | 'RULE_TOO_LONG';

/** What would be wrong with a folder after saving it */
export function checkFolders(folders: Map<string, RuleFolder>): FolderProblem | undefined {
    const lengths = new Map<string, number>();
    const open = new Set<string>();

    /** `undefined`: it needs itself */
    const length = (id: string): number | undefined => {
        if (open.has(id)) {
            return undefined;
        }

        if (!lengths.has(id)) {
            const folder = folders.get(id)!;
            let total = 1 + ruleItems(folder.rule).length;

            open.add(id);

            for (const named of namedFolders(folder)) {
                const more = length(named);

                if (more === undefined) {
                    return undefined;
                }

                total += more;
            }

            open.delete(id);
            lengths.set(id, total);
        }

        return lengths.get(id);
    };

    for (const id of folders.keys()) {
        const total = length(id);

        if (total === undefined) {
            return 'FOLDER_CYCLE';
        }

        if (total > MAX_LENGTH) {
            return 'RULE_TOO_LONG';
        }
    }

    return undefined;
}
