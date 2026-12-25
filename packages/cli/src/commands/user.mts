import {Command, Option} from "@commander-js/extra-typings";
import {createUser, dropPrincipal, listUsers, renameUser, resetPassword} from "@psgmc/postgres";

import {type Context, generatePassword, password, withPostgres} from "../io.mjs";

/**
 * Register login management and privilege-aware user listings.
 * @category cli
 */
export function users(ctx: () => Context) {
    const group = new Command("user");

    group
        .command("list")
        .option("--scope <scope>", "instance, database or schema", "instance")
        .option("--schema <name>", "Defaults to current_schema()")
        .action((opts) => withPostgres(ctx(), (sql) => listUsers(sql, opts.scope, opts.schema)));
    group
        .command("add <name>")
        .option("--password-stdin", "Read the new password from stdin")
        .addOption(
            new Option("--access <role>", "Join an application template role of the selected database").choices([
                "migrator",
                "read-write",
            ] as const),
        )
        .action(async (name, opts) => {
            const value = await password(opts.passwordStdin, "New user password");
            await withPostgres(ctx(), (sql) => createUser(sql, name, value, opts.access));
        });

    group
        .command("rename <name> <new-name>")
        .description("Rename a login")
        .action((name, newName) => withPostgres(ctx(), (sql) => renameUser(sql, name, newName)));

    group
        .command("reset-password <name>")
        .description("Set a new password, or generate and print a URL-safe one when none is supplied")
        .option("--password", "Prompt for the new password")
        .option("--password-stdin", "Read the new password from stdin")
        .action(async (name, opts) => {
            const supplied =
                opts.password || opts.passwordStdin
                    ? await password(opts.passwordStdin, "New user password")
                    : undefined;
            const value = supplied ?? generatePassword();

            await withPostgres(ctx(), async (sql) => {
                await resetPassword(sql, name, value);
                if (supplied === undefined) return {user: name, password: value};
            });
        });

    group.command("remove <name>").action((name) => withPostgres(ctx(), (sql) => dropPrincipal(sql, name, true)));
    return group;
}
