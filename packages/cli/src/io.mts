import {readFileSync} from "node:fs";

import {password as hiddenInput} from "@inquirer/prompts";
import {connect} from "@psgmc/postgres";
import {Vault} from "@psgmc/vault";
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
 * Run an operation against the selected database and print its JSON result.
 * @category cli
 */
export async function withPostgres(ctx: Context, fn: (sql: SQL) => Promise<unknown>) {
    if (!ctx.profile) throw new Error("Select a connection with --profile <name>");
    const settings = withVault((v) => v.get(ctx.profile!));
    await using sql = connect(settings, ctx.database);
    const result = await fn(sql);

    console.log(JSON.stringify(result ?? {ok: true}, null, 2));
}
