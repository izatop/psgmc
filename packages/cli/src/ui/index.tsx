import {runtime} from "@typesec/runtime";
import {Box, render, Text, useApp} from "ink";
import {type ReactNode, useMemo, useRef, useState} from "react";

import {type Context, queryPostgres, withVault} from "../io.mjs";
import {Connections, SwitchContext} from "./connections.jsx";
import {Databases} from "./databases.jsx";
import {Principals} from "./principals.jsx";
import {type Shell, ShellContext, useLayout, useLoad} from "./shell.jsx";
import {clean, color, type Tab, tabs} from "./theme.mjs";

const labels: Record<Tab, string> = {
    connection: "Connections",
    database: "Databases",
    user: "Users",
    role: "Roles",
    template: "Templates",
};

function ContextBar({context}: {context: Context}) {
    const {columns} = useLayout();
    const {data, error} = useLoad(async () => {
        if (!context.profile) return "";
        const [server] = await queryPostgres(
            context,
            (sql) => sql`SELECT current_setting('server_version') AS version`,
        );
        return "PostgreSQL " + server.version.split(" ")[0];
    }, JSON.stringify(context));
    if (!context.profile) {
        return (
            <Box backgroundColor={color.raised} paddingX={1} width={columns}>
                <Text color={color.warn}>No connection selected</Text>
            </Box>
        );
    }

    const settings = withVault((v) => v.get(context.profile!));
    return (
        <Box backgroundColor={color.raised} gap={2} height={1} overflow="hidden" width={columns}>
            <Box flexShrink={0}>
                <Text bold backgroundColor={color.focus} color={color.ink}>{` ${clean(context.profile)} `}</Text>
            </Box>
            <Box flexShrink={0}>
                <Text bold color={color.text}>
                    {clean(context.database ?? settings.database)}
                </Text>
            </Box>
            <Box flexGrow={1}>
                <Text color={color.dim} wrap="truncate">
                    {clean(`${settings.user}@${settings.host}:${settings.port}`)}
                </Text>
            </Box>
            <Box flexShrink={0} paddingRight={1}>
                <Text color={error ? color.danger : color.dim}>
                    {error ? "not reachable" : (data ?? "connecting…")}
                </Text>
            </Box>
        </Box>
    );
}

function App(props: {context: Context; tab: Tab}) {
    const {exit} = useApp();
    const {columns} = useLayout();
    const [context, setContext] = useState(props.context);
    const [tab, setTab] = useState(props.tab);
    const [view, setView] = useState<ReactNode>();
    const [message, setMessage] = useState("");
    const selection = useRef(new Map<string, string>()).current;
    const shell = useMemo<Shell>(() => {
        const go = (next: Tab) => {
            setMessage("");
            setTab(next);
        };
        const open = (next: ReactNode) => {
            setMessage("");
            setView(next);
        };
        return {
            context,
            setContext: (next) => {
                selection.delete("databases");
                setContext(next);
            },
            selection,
            go,
            open,
            close: (text = "") => {
                setView(undefined);
                setMessage(text);
            },
            globalKey: (input) => {
                if (input === "q") exit();
                else if (input === "ctrl+k") open(<SwitchContext />);
                else if (/^[1-5]$/.test(input)) go(tabs[Number(input) - 1]!);
            },
        };
    }, [context]);

    const current = context.profile ? tab : "connection";
    const screens: Record<Tab, ReactNode> = {
        connection: <Connections />,
        database: <Databases key="database" />,
        user: <Principals key="user" kind="user" />,
        role: <Principals key="role" kind="role" />,
        template: <Databases key="template" templates />,
    };
    return (
        <ShellContext value={shell}>
            <Box flexDirection="column" width={columns}>
                <ContextBar context={context} />
                <Box height={1} marginY={1} overflow="hidden">
                    <Text wrap="truncate">
                        {tabs.map((name, i) => (
                            <Text
                                key={name}
                                backgroundColor={name === current ? color.selected : undefined}
                                bold={name === current}
                                color={name === current ? color.text : color.dim}>
                                {` ${i + 1} ${labels[name]} `}
                            </Text>
                        ))}
                        {message && <Text color={color.ok}>{"  ✓ " + clean(message)}</Text>}
                    </Text>
                </Box>
                {view ?? screens[current]}
            </Box>
        </ShellContext>
    );
}

/**
 * Run the full-screen interface until the operator quits.
 * @category ui
 */
export async function runInterface(context: Context, tab?: Tab) {
    const names = withVault((v) => v.names());
    if (context.profile && !names.includes(context.profile)) throw new Error("Profile not found");
    const profile = context.profile ?? (names.length === 1 ? names[0] : undefined);
    const app = render(<App context={{...context, profile}} tab={tab ?? (profile ? "user" : "connection")} />, {
        alternateScreen: true,
        interactive: true,
    });

    // Leave the alternate screen when the process receives SIGTERM.
    runtime().signal.addEventListener("abort", () => app.unmount(), {once: true});
    await app.waitUntilExit();
}
