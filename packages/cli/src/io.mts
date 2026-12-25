import {randomBytes} from "node:crypto";
import {lookup} from "node:dns/promises";
import {readFileSync} from "node:fs";

import {password as hiddenInput} from "@inquirer/prompts";
import {connect} from "@psgmc/postgres";
import {type Profile, Vault} from "@psgmc/vault";
import type {SQL} from "bun";

/**
 * Read a PostgreSQL password from a hidden terminal prompt or explicitly piped input.
 * @category cli
 */
export async function password(fromStdin: boolean | undefined, message: string) {
    if (fromStdin && process.stdin.isTTY)
        throw new Error("Pipe the password to stdin or omit --password-stdin for a hidden prompt");
    if (!fromStdin && !process.stdin.isTTY)
        throw new Error("Use --password-stdin to supply a password without a terminal");

    const value = fromStdin
        ? (await Bun.stdin.text()).replace(/\r?\n$/, "")
        : await hiddenInput({message}, {output: process.stderr});
    if (!value || value.includes("\0")) throw new Error("A nonempty PostgreSQL password is required");
    return value;
}

/**
 * Scope access to the profile store to a synchronous operation.
 * @category cli
 */
export function withVault<T>(fn: (vault: Vault) => T) {
    const key = readFileSync("/run/secrets/psgmc-key");
    using vault = new Vault(process.env.PSGMC_STORE ?? "/data/profiles.sqlite", key);
    return fn(vault);
}

/**
 * Identify the saved connection and the database override for a command.
 * @category cli
 */
export type Context = {profile?: string; database?: string};

/**
 * Open a connection and report the endpoint and driver diagnostics if the handshake fails.
 * @category cli
 */
export async function openPostgres(settings: Profile, database = settings.database) {
    if (settings.host.includes("://") || settings.host.includes("@"))
        throw new Error("Enter a PostgreSQL hostname or IP address in the host field.");
    const sql = connect(settings, database);
    try {
        await sql.connect();
        return sql;
    } catch (error) {
        await sql.close();
        const message = error instanceof Error ? error.message : "Connection failed";
        const code = error instanceof Error && "code" in error ? String(error.code) : "";
        let detail = message;
        if (code === "ERR_POSTGRES_CONNECTION_REFUSED") {
            try {
                const addresses = await lookup(settings.host, {all: true});
                detail += ". Host resolves to " + addresses.map(({address}) => address).join(", ");
            } catch (lookupError) {
                detail += ". DNS lookup failed";
                if (lookupError instanceof Error && "code" in lookupError) detail += " (" + lookupError.code + ")";
            }
        }

        throw new Error(
            `PostgreSQL host=${settings.host} port=${settings.port} database=${database} tls=${settings.tls}: ${detail}` +
                (code ? ` [${code}]` : ""),
        );
    }
}

/**
 * Run an operation against the selected database and return its result.
 * @category cli
 */
export async function queryPostgres<T>(ctx: Context, fn: (sql: SQL) => Promise<T>) {
    if (!ctx.profile) throw new Error("Select a connection with --profile <name>");
    const settings = withVault((v) => v.get(ctx.profile!));
    await using sql = await openPostgres(settings, ctx.database);
    return await fn(sql);
}

/**
 * Run an operation against the selected database and print its JSON result.
 * @category cli
 */
export async function withPostgres(ctx: Context, fn: (sql: SQL) => Promise<unknown>) {
    const result = await queryPostgres(ctx, fn);
    console.log(JSON.stringify(result ?? {ok: true}, null, 2));
}

/**
 * Generate a password whose characters need no percent-encoding in a connection URL.
 * @category cli
 */
export function generatePassword() {
    return randomBytes(24).toString("hex");
}
