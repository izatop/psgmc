import {Command} from "@commander-js/extra-typings";
import {createDatabase, listDatabases} from "@psgmc/postgres";

import {type Context, withPostgres} from "../io.mjs";

/**
 * Register database creation commands for the selected instance.
 * @category cli
 */
export function databases(ctx: () => Context) {
    const group = new Command("database");
    group
        .command("list")
        .description("List databases, owners and application template roles")
        .action(() => withPostgres(ctx(), listDatabases));
    group.command("add <name>").action((name) => withPostgres(ctx(), (sql) => createDatabase(sql, name)));

    return group;
}
