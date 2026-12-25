import type {Command} from "@commander-js/extra-typings";
import {confirm, input, select} from "@inquirer/prompts";

import {type Context, withVault} from "./io.mjs";

async function choose(message: string, values: string[]) {
    if (!values.length) throw new Error("No choices available for " + message);
    const choices = values.map((value) => ({name: value, value}));

    return select({message, choices}, {output: process.stderr});
}

function field(message: string, required: boolean, defaultValue?: string) {
    return input(
        {message, default: defaultValue, validate: (value) => !required || !!value.trim() || "A value is required"},
        {output: process.stderr},
    );
}

/**
 * Collect one operation through terminal menus and return its Commander arguments.
 * @category cli
 */
export async function interactiveArgs(
    groups: Command[],
    groupName?: string,
    operation?: string,
    context: Context = {},
) {
    if (!process.stdin.isTTY) throw new Error("Interactive mode requires a terminal. Use --help for CLI options.");
    groupName ??= await choose(
        "Command group",
        groups.map((group) => group.name()),
    );
    const group = groups.find((cmd) => cmd.name() === groupName);
    if (!group) throw new Error("Unknown command group: " + groupName);

    operation ??= await choose(
        "Operation",
        group.commands.map((command) => command.name()),
    );
    const command = group.commands.find((cmd) => cmd.name() === operation);
    if (!command) throw new Error("Unknown operation: " + operation);

    const selectProfile = async () => {
        const names = withVault((v) => v.names());
        if (!names.length) throw new Error("Add a connection profile first (connection → add)");
        return choose("Connection profile", names);
    };
    const args: string[] = [];
    if (groupName !== "connection") {
        args.push("--profile=" + (context.profile ?? (await selectProfile())));
        const database = context.database ?? (await field("Database override (Enter for profile default)", false));
        if (database) args.push("--database=" + database);
    }

    args.push(groupName, operation);
    const positional: string[] = [];
    for (const arg of command.registeredArguments) {
        positional.push(
            groupName === "connection" && operation !== "add"
                ? await selectProfile()
                : await field(arg.name(), arg.required),
        );
    }

    let scope: string | undefined;
    for (const option of command.options) {
        if (option.long === "--schema" && scope !== "schema") continue;
        let value: string;
        switch (option.long) {
            case "--preset":
                value = await choose("Role preset", ["application"]);
                break;
            case "--scope":
                scope = await choose("User scope", ["instance", "database", "schema"]);
                value = scope;
                break;
            case "--tls":
                value = await choose("TLS mode", ["verify-full", "disable"]);
                break;
            case "--password-stdin":
                continue;
            case "--password":
                if (
                    await confirm(
                        {message: "Enter the password manually? (No generates one)", default: false},
                        {output: process.stderr},
                    )
                )
                    args.push("--password");
                continue;
            default:
                value = await field(option.long!.slice(2), option.mandatory, option.defaultValue);
        }

        if (value) args.push(option.long + "=" + value);
    }

    return [...args, "--", ...positional];
}
