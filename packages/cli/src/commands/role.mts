import {Command} from "@commander-js/extra-typings";
import {createPrincipal, dropPrincipal, membership} from "@psgmc/postgres";

import {type Context, withPostgres} from "../io.mjs";

/**
 * Register the commands for group roles and direct membership.
 * @category cli
 */
export function roles(ctx: () => Context) {
    const group = new Command("role");
    group.command("add <name>").action((name) => withPostgres(ctx(), (sql) => createPrincipal(sql, name)));
    group.command("remove <name>").action((name) => withPostgres(ctx(), (sql) => dropPrincipal(sql, name, false)));
    for (const verb of ["grant", "revoke"]) {
        group
            .command(verb)
            .argument("<role>")
            .argument("<user>")
            .action((role, user) => withPostgres(ctx(), (sql) => membership(sql, role, user, verb === "grant")));
    }
    return group;
}
