import {Command, CommanderError} from "@commander-js/extra-typings";

import {connections} from "./commands/connection.mjs";
import {databases} from "./commands/database.mjs";
import {roles} from "./commands/role.mjs";
import {users} from "./commands/user.mjs";
import {interactiveArgs} from "./interactive.mjs";

/**
 * Run a flag-based command or guide the operator through a single operation.
 * @category cli
 */
export async function main(argv: string[]) {
    const root = new Command("psgmc")
        .description("Manage PostgreSQL connections, databases, users and roles")
        .option("-p, --profile <name>", "Saved connection")
        .option("-d, --database <db>", "Override the profile database");
    const ctx = () => root.opts();
    const groups = [connections(), databases(ctx), users(ctx), roles(ctx)];
    for (const group of groups) root.addCommand(group);

    root.command("nodemon")
        .description("Keep a detached container running for docker exec sessions")
        .action(async () => {
            await new Promise<void>((resolve) => {
                // Hold the event loop open even when the container has no terminal.
                const keepAlive = setInterval(() => {}, 86_400_000);
                const stop = () => {
                    clearInterval(keepAlive);
                    process.off("SIGTERM", stop);
                    process.off("SIGINT", stop);
                    resolve();
                };

                process.once("SIGTERM", stop);
                process.once("SIGINT", stop);
                console.log("Ready for docker exec sessions");
            });
        });

    root.command("interactive [group] [operation]")
        .alias("shell")
        .description("Choose and run one operation")
        .action(async (group, operation) => {
            const args = await interactiveArgs(groups, group, operation, ctx());
            await root.parseAsync(args, {from: "user"});
        });

    try {
        const bareCommand =
            process.stdin.isTTY &&
            argv.length <= 2 &&
            groups.some(
                (group) =>
                    group.name() === argv[0] &&
                    (argv.length === 1 || group.commands.some((cmd) => cmd.name() === argv[1])),
            );
        const args = !argv.length || bareCommand ? ["interactive", ...argv] : argv;
        await root.parseAsync(args, {from: "user"});
    } catch (error) {
        if (error instanceof Error && error.name === "ExitPromptError") {
            process.exitCode = 130;
            return;
        }

        if (!(error instanceof CommanderError))
            console.error(error instanceof Error ? error.message : "Command failed");
        process.exitCode = error instanceof CommanderError ? error.exitCode : 1;
    }
}
