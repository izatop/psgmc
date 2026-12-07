import {randomBytes} from "node:crypto";
import {chmodSync, linkSync, lstatSync, mkdirSync, mkdtempSync, rmSync, writeFileSync} from "node:fs";
import {join} from "node:path";

/**
 * Publish complete secret files atomically and preserve any previously initialized values.
 * @category migrations
 */
export function initSecrets(directory: string) {
    mkdirSync(directory, {recursive: true, mode: 0o700});
    const staging = mkdtempSync(join(directory, ".init-"));
    const created: string[] = [];

    try {
        const name = "master.key";
        const target = join(directory, name);
        const temporary = join(staging, name);
        const bytes = randomBytes(32);
        writeFileSync(temporary, bytes, {mode: 0o600});
        chmodSync(temporary, 0o444);

        try {
            linkSync(temporary, target);
            created.push(name);
        } catch (error) {
            if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
            if (!lstatSync(target).isFile()) throw new Error("Expected a regular secret file: " + name);
        }
    } finally {
        rmSync(staging, {recursive: true, force: true});
    }

    return created;
}
