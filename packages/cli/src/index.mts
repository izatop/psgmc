import {Command, CommanderError} from "@commander-js/extra-typings";
import {runtime, use} from "@typesec/runtime";

import {connections} from "./commands/connection.mjs";
import {databases} from "./commands/database.mjs";
import {roles} from "./commands/role.mjs";
import {users} from "./commands/user.mjs";
import {interactiveArgs} from "./interactive.mjs";
import {PromptCancelled} from "./prompt.mjs";
import {tabs} from "./ui/theme.mjs";

/**
 * Run a flag-based command or guide the operator through a single operation.
 * Failures set the exit code. SIGINT and SIGTERM stop the command through the runtime signal.
 * @category cli
 */
export async function execute(argv: string[]) {
    const {signal} = runtime();
    const stopped = Promise.withResolvers<void>();
    signal.addEventListener("abort", () => stopped.resolve(), {once: true});
    let resident = false;

    const root = new Command("psgmc")
        .description("Manage PostgreSQL connections, databases, users and roles")
        .option("-p, --profile <name>", "Saved connection")
        .option("-d, --database <db>", "Override the profile database");
    const ctx = () => root.opts();
    const groups = [connections(), databases(ctx), users(ctx), roles(ctx)];
    for (const group of groups) {
        root.addCommand(group);
    }

    root.command("nodemon")
        .description("Keep a detached container running for docker exec sessions")
        .action(async () => {
            // Hold the event loop open even when the container has no terminal.
            const keepAlive = setInterval(() => {}, 86_400_000);
            use().defer(() => clearInterval(keepAlive));
            resident = true;

            console.log("Ready for docker exec sessions");
            await stopped.promise;
        });

    root.command("interactive [group] [operation]", {isDefault: true})
        .alias("shell")
        .description("Open the terminal interface, or be prompted for one operation")
        .action(async (group, operation) => {
            if (group && operation) {
                const args = await interactiveArgs(groups, group, operation, ctx());
                await root.parseAsync(args, {from: "user"});
                return;
            }

            if (group && !tabs.some((name) => name === group)) throw new Error("Unknown command or section: " + group);
            if (!process.stdin.isTTY || !process.stdout.isTTY)
                throw new Error("The interface requires a terminal. Use --help for CLI options.");
            // Containers rarely forward COLORTERM. Every common terminal supports 256 colors.
            if (!process.env.COLORTERM && !process.env.NO_COLOR) process.env.FORCE_COLOR ??= "2";
            const {runInterface} = await import("./ui/index.jsx");
            await runInterface(
                ctx(),
                tabs.find((name) => name === group),
            );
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
        await Promise.race([root.parseAsync(args, {from: "user"}), stopped.promise]);
        // Stopping the resident command is its normal end.
        if (signal.aborted && !resident) process.exitCode = String(signal.reason).endsWith("SIGTERM") ? 143 : 130;
    } catch (error) {
        if (error instanceof PromptCancelled) {
            process.exitCode = 130;
            return;
        }

        if (!(error instanceof CommanderError))
            console.error(error instanceof Error ? error.message : "Command failed");
        process.exitCode = error instanceof CommanderError ? error.exitCode : 1;
    }
}
