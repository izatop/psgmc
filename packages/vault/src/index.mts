import {Database} from "bun:sqlite";
import {createCipheriv, createDecipheriv, createHmac, hkdfSync, randomBytes} from "node:crypto";
import {mkdirSync} from "node:fs";
import {dirname} from "node:path";

import {pipeline, schema} from "@typesec/pipe";
import {z} from "zod";

const field = z
    .string()
    .min(1)
    .refine((value) => !value.includes("\0"));

/**
 * Validate connection settings at CLI and storage boundaries.
 * @category vault
 */
export const profile = pipeline(
    schema(
        z.object({
            host: field,
            port: z.coerce.number().int().min(1).max(65535),
            database: field,
            user: field,
            password: field,
            tls: z.enum(["verify-full", "disable"]),
        }),
    ),
);

/**
 * Describe the validated settings needed to open a PostgreSQL connection.
 * @category vault
 */
export type Profile = ReturnType<typeof profile.parse>;

/**
 * Store authenticated encrypted connection profiles in SQLite.
 * @category vault
 */
export class Vault {
    #db: Database;
    #encryption: Buffer;
    #lookup: Buffer;

    constructor(path: string, key: Buffer) {
        if (key.length !== 32) throw new Error("Master key must contain exactly 32 raw bytes");
        const derive = (label: string) => Buffer.from(hkdfSync("sha256", key, "psgmc-v1", label, 32));
        this.#encryption = derive("encryption");
        this.#lookup = derive("lookup");
        mkdirSync(dirname(path), {recursive: true, mode: 0o700});
        this.#db = new Database(path, {create: true});
        try {
            this.#db.exec(
                "PRAGMA busy_timeout=5000; CREATE TABLE IF NOT EXISTS profiles(id TEXT PRIMARY KEY, payload BLOB NOT NULL)",
            );

            this.#db.exec(
                "CREATE TABLE IF NOT EXISTS vault_key(slot INTEGER PRIMARY KEY CHECK(slot=1), verifier TEXT NOT NULL)",
            );

            const verifier = createHmac("sha256", key).update("psgmc-v1 key check").digest("hex");
            this.#db.query("INSERT OR IGNORE INTO vault_key VALUES (1, ?)").run(verifier);
            if (!this.#db.query("SELECT 1 FROM vault_key WHERE slot=1 AND verifier=?").get(verifier)) {
                throw new Error("Incorrect vault key");
            }
        } catch (error) {
            this.#db.close();
            throw error;
        }
    }

    #id(name: string) {
        if (!name.trim()) throw new Error("Profile name is required");
        return createHmac("sha256", this.#lookup).update(name).digest("hex");
    }

    #open(id: string, payload: Uint8Array) {
        const bytes = Buffer.from(payload);
        const cipher = createDecipheriv("aes-256-gcm", this.#encryption, bytes.subarray(0, 12));
        cipher.setAAD(Buffer.from(id));
        cipher.setAuthTag(bytes.subarray(12, 28));
        const record = JSON.parse(Buffer.concat([cipher.update(bytes.subarray(28)), cipher.final()]).toString());
        return {name: String(record.name), settings: profile.parse(record.settings)};
    }

    /**
     * Authenticate and decrypt a single saved connection profile.
     * @category vault
     */
    get(name: string) {
        const id = this.#id(name);
        const row = this.#db.query<{payload: Uint8Array}, [string]>("SELECT payload FROM profiles WHERE id=?").get(id);
        if (!row) throw new Error("Profile not found");
        return this.#open(id, row.payload).settings;
    }

    /**
     * Read the sorted names of saved profiles without exposing their connection settings.
     * @category vault
     */
    names() {
        return this.#db
            .query<{id: string; payload: Uint8Array}, []>("SELECT id,payload FROM profiles")
            .all()
            .map((row) => this.#open(row.id, row.payload).name)
            .sort();
    }

    /**
     * Create a profile or explicitly replace an existing profile.
     * @category vault
     */
    save(name: string, input: Profile, replace: boolean) {
        const id = this.#id(name);
        const settings = profile.parse(input);
        const nonce = randomBytes(12);
        const cipher = createCipheriv("aes-256-gcm", this.#encryption, nonce);
        cipher.setAAD(Buffer.from(id));
        const data = Buffer.concat([cipher.update(JSON.stringify({name, settings})), cipher.final()]);
        const payload = Buffer.concat([nonce, cipher.getAuthTag(), data]);
        const result = replace
            ? this.#db.query("UPDATE profiles SET payload=? WHERE id=?").run(payload, id)
            : this.#db.query("INSERT OR IGNORE INTO profiles(id,payload) VALUES(?,?)").run(id, payload);
        if (!result.changes) throw new Error(replace ? "Profile not found" : "Profile already exists");
    }

    /**
     * Delete the saved profile with the given name.
     * @category vault
     */
    remove(name: string) {
        if (!this.#db.query("DELETE FROM profiles WHERE id=?").run(this.#id(name)).changes)
            throw new Error("Profile not found");
    }

    [Symbol.dispose]() {
        this.#db.close();
    }
}
