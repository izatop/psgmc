import {Command} from "@commander-js/extra-typings";
import {connect} from "@psgmc/postgres";
import {profile} from "@psgmc/vault";

import {password, withVault} from "../io.mjs";

/**
 * Register commands for managing saved connection profiles.
 * @category cli
 */
export function connections() {
    const group = new Command("connection");
    group.command("list").action(() => {
        console.log(JSON.stringify(withVault((v) => v.names())));
    });

    for (const action of ["add", "replace"]) {
        group
            .command(action)
            .argument("<name>")
            .description("Save a complete connection profile")
            .requiredOption("--host <host>")
            .option("--port <port>", "PostgreSQL port", "5432")
            .requiredOption("--user <user>")
            .option("--database-name <db>", "Default database", "postgres")
            .option("--tls <mode>", "verify-full or disable", "verify-full")
            .option("--password-stdin", "Read the PostgreSQL password from stdin")
            .action(async (name, opts) => {
                const settings = profile.parse({
                    ...opts,
                    database: opts.databaseName,
                    password: await password(opts.passwordStdin, "PostgreSQL password"),
                });

                if (action === "add") {
                    await using sql = connect(settings);
                    await sql`SELECT 1`;
                }

                withVault((v) => v.save(name, settings, action === "replace"));
                console.log(JSON.stringify({ok: true}));
            });
    }
    group.command("remove <name>").action((name) => {
        withVault((v) => v.remove(name));
        console.log(JSON.stringify({ok: true}));
    });

    return group;
}
