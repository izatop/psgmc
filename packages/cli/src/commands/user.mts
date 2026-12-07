import {Command} from "@commander-js/extra-typings";
import {changeUser, createPrincipal, dropPrincipal, listUsers} from "@psgmc/postgres";

import {type Context, password, withPostgres} from "../io.mjs";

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
        .action(async (name, opts) => {
            const value = await password(opts.passwordStdin, "New user password");
            await withPostgres(ctx(), (sql) => createPrincipal(sql, name, value));
        });

    group
        .command("change <name>")
        .option("--new-name <name>")
        .option("--password", "Prompt for a new password")
        .option("--password-stdin", "Read the new password from stdin")
        .action(async (name, opts) => {
            const value =
                opts.password || opts.passwordStdin
                    ? await password(opts.passwordStdin, "New user password")
                    : undefined;
            await withPostgres(ctx(), (sql) => changeUser(sql, name, opts.newName, value));
        });

    group.command("remove <name>").action((name) => withPostgres(ctx(), (sql) => dropPrincipal(sql, name, true)));
    return group;
}
