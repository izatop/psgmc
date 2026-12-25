import {Database} from "bun:sqlite";
import {expect, test} from "bun:test";
import {randomBytes} from "node:crypto";
import {mkdtempSync, readFileSync, rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";

import {profile, Vault} from "./index.mjs";

test("persist only authenticated ciphertext and reject damaged records", () => {
    const dir = mkdtempSync(join(tmpdir(), "psgmc-"));
    const path = join(dir, "db");
    const key = randomBytes(32);
    const data = profile.parse({
        host: "secret-host.example",
        user: "secret-user",
        password: "secret-password",
        port: "5432",
        database: "secret-db",
        tls: "verify-full",
    });

    const name = "secret-profile";

    try {
        {
            using vault = new Vault(path, key);
            vault.save(name, data, false);
            expect(() => vault.save(name, data, false)).toThrow("already exists");
            expect(() => vault.save("unknown", data, true)).toThrow("not found");
        }

        const file = readFileSync(path);
        for (const sensitive of [name, data.host, data.user, data.password, data.database]) {
            expect(file.includes(sensitive)).toBeFalse();
        }

        using reopened = new Vault(path, key);
        expect(reopened.get(name)).toEqual(data);
        reopened.save(name, {...data, port: 6543}, true);
        expect(reopened.get(name).port).toBe(6543);
        expect(reopened.names()).toEqual([name]);
        expect(() => {
            using wrong = new Vault(path, randomBytes(32));
            wrong.names();
        }).toThrow();
        using db = new Database(path);
        db.exec("UPDATE profiles SET payload=zeroblob(length(payload))");
        expect(() => reopened.get(name)).toThrow();
    } finally {
        rmSync(dir, {recursive: true, force: true});
    }
});

test("validate port and encryption key", () => {
    expect(() =>
        profile.parse({host: "localhost", port: 65536, user: "u", database: "d", password: "p", tls: "disable"}),
    ).toThrow();
    expect(() => new Vault(":memory:", Buffer.alloc(12))).toThrow("32 raw bytes");
});
