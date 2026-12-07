import {expect, test} from "bun:test";
import {mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, unlinkSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";

import {initSecrets} from "../../initSecrets.mjs";

test("initialize only the vault key and preserve its value across runs", () => {
    const root = mkdtempSync(join(tmpdir(), "psgmc-"));
    const dir = join(root, "secrets");
    try {
        expect(initSecrets(dir)).toEqual(["master.key"]);
        const key = readFileSync(join(dir, "master.key"));
        expect(key).toHaveLength(32);
        expect(initSecrets(dir)).toEqual([]);
        expect(readdirSync(dir)).toEqual(["master.key"]);
        expect(readFileSync(join(dir, "master.key"))).toEqual(key);

        unlinkSync(join(dir, "master.key"));
        mkdirSync(join(dir, "master.key"));
        expect(() => initSecrets(dir)).toThrow("regular secret file");
    } finally {
        rmSync(root, {recursive: true, force: true});
    }
});
