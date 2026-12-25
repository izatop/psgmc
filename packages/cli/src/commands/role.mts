import {Command} from "@commander-js/extra-typings";
import {applyApplicationRoles, createPrincipal, dropPrincipal, listRoles, membership, showRole} from "@psgmc/postgres";

import {type Context, withPostgres} from "../io.mjs";

/**
 * Register the commands for group roles and direct membership.
 * @category cli
 */
export function roles(ctx: () => Context) {
    const group = new Command("role");
    group
        .command("list")
        .description("List instance roles and direct members")
        .action(() => withPostgres(ctx(), listRoles));
    group
        .command("show <name>")
        .description("Show role attributes, memberships and direct object grants")
        .action((name) => withPostgres(ctx(), (sql) => showRole(sql, name)));
    group.command("add <name>").action((name) => withPostgres(ctx(), (sql) => createPrincipal(sql, name)));
    group
        .command("apply")
        .description("Make a migration role the database owner and provision a read-write role")
        .option("--preset <name>", "Role preset", "application")
        .option("--rebind", "Take over template roles bound to another or a removed database")
        .action(async ({preset, rebind}) => {
            if (preset !== "application") throw new Error("Unknown role preset: " + preset);
            await withPostgres(ctx(), (sql) => applyApplicationRoles(sql, rebind));
        });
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
