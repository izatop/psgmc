import {type Profile, profile} from "@psgmc/vault";
import {Box, Text} from "ink";
import {useState} from "react";

import {openPostgres, queryPostgres, withVault} from "../io.mjs";
import {type Action, Confirm, type Field, Form, type Values} from "./form.jsx";
import {Facts, Keys, List, Message, Page, Panel, useLayout, useLoad, useShell} from "./shell.jsx";
import {clean, color} from "./theme.mjs";

function savedProfiles() {
    return withVault((v) => v.names().map((name) => ({name, settings: v.get(name)})));
}

async function probe(settings: Profile) {
    await using sql = await openPostgres(settings);
    const [server] = await sql`SELECT current_setting('server_version') AS version`;
    return "Connected to PostgreSQL " + server.version.split(" ")[0];
}

function ConnectionForm({name, saved}: {name?: string; saved?: Profile}) {
    const {close, setContext, selection} = useShell();
    const parse = (values: Values) => {
        try {
            return profile.parse({
                host: values.host!,
                port: values.port!,
                user: values.user!,
                password: values.password || saved?.password || "",
                database: values.database!,
                tls: values.tls === "disable" ? "disable" : "verify-full",
            });
        } catch (error) {
            const issues = (error as {issues?: {path: PropertyKey[]}[]}).issues;
            if (!issues) throw error;
            throw new Error("Check these fields: " + issues.map((issue) => String(issue.path[0])).join(", "));
        }
    };
    const fields: Field[] = [
        ...(name ? [] : [{name: "name", label: "Name", placeholder: "production"}]),
        {name: "host", label: "Host", value: saved?.host, placeholder: "db.example.org"},
        {name: "port", label: "Port", value: String(saved?.port ?? 5432)},
        {name: "user", label: "Login", value: saved?.user},
        {name: "password", label: "Password", secret: true, placeholder: saved && "unchanged"},
        {name: "database", label: "Default database", value: saved?.database ?? "postgres"},
        {
            name: "tls",
            label: "TLS",
            value: saved?.tls,
            choices: [
                {value: "verify-full", label: "verify-full"},
                {value: "disable", label: "disable"},
            ],
        },
    ];
    const actions: Action[] = [
        {
            label: name ? "Save" : "Save and connect",
            run: async (values) => {
                const target = name ?? values.name!;
                const settings = parse(values);
                if (!target.trim()) throw new Error("Check the name field");
                if (!name) await probe(settings);
                withVault((v) => v.save(target, settings, !!name));
                selection.set("connections", target);
                if (!name) setContext({profile: target});
                close("Saved connection " + target);
            },
        },
        {label: "Test", run: (values) => probe(parse(values))},
        {label: "Cancel", run: async () => close()},
    ];
    return (
        <Form
            actions={actions}
            fields={fields}
            note={
                <Text color={color.dim}>
                    {name
                        ? "Leave Password empty to keep the saved one. Save does not test the connection."
                        : "The connection is tested before it is saved. The vault encrypts the whole profile."}
                </Text>
            }
            title={name ? "Edit " + name : "New connection"}
        />
    );
}

/**
 * Manage saved connections and choose the current one.
 * @category ui
 */
export function Connections() {
    const {context, setContext, open, close, go, globalKey, selection} = useShell();
    const {wide, listHeight} = useLayout();
    const [revision, reload] = useState(0);
    const {data, error} = useLoad(async () => savedProfiles(), "profiles" + revision);
    const [selected, select] = useState<{name: string; settings: Profile}>();
    if (error) return <Message onRetry={() => reload((n) => n + 1)} text={error} title="Vault" tone={color.danger} />;
    if (!data) return <Message text="Reading the vault…" title="Connections" />;

    if (context.profile && !selection.has("connections")) selection.set("connections", context.profile);
    const onKey = (input: string, item: (typeof data)[number] | undefined) => {
        if (input === "n") open(<ConnectionForm />);
        else if (item && input === "enter") {
            setContext({profile: item.name});
            go("user");
        } else if (item && input === "e") open(<ConnectionForm name={item.name} saved={item.settings} />);
        else if (item && input === "x") {
            open(
                <Confirm
                    label={"Remove " + item.name}
                    run={async () => {
                        withVault((v) => v.remove(item.name));
                        if (context.profile === item.name) setContext({});
                        close("Removed connection " + item.name);
                    }}
                    text="Only the saved profile is deleted. The database and its login stay as they are."
                    title={"Remove connection " + clean(item.name) + "?"}
                />,
            );
        } else globalKey(input);
    };
    return (
        <Page
            detail={
                selected && (
                    <Panel grow title={selected.name}>
                        <Facts
                            items={[
                                ["Host", selected.settings.host],
                                ["Port", String(selected.settings.port)],
                                ["Login", selected.settings.user],
                                ["Password", "saved"],
                                ["Default database", selected.settings.database],
                                ["TLS", selected.settings.tls],
                                ["In use", selected.name === context.profile ? "yes" : "no"],
                            ]}
                        />
                    </Panel>
                )
            }
            keys={[
                ["Enter", "use"],
                ["n", "new"],
                ["e", "edit"],
                ["x", "remove"],
                ["/", "filter"],
                ["Ctrl+K", "switch context"],
                ["q", "quit"],
            ]}
            list={
                <Panel focused height={listHeight} title="Saved connections" width={wide ? 60 : undefined}>
                    <List
                        columns={[
                            {title: "Name", width: 18, value: (item) => item.name},
                            {title: "Database", width: 14, value: (item) => item.settings.database, dim: true},
                            {title: "Host", width: 18, value: (item) => item.settings.host, dim: true},
                        ]}
                        empty="No saved connections. Press n to add one."
                        height={listHeight - 4}
                        id="connections"
                        items={data}
                        name={(item) => item.name}
                        onChange={select}
                        onKey={onKey}
                    />
                </Panel>
            }
        />
    );
}

/**
 * Choose the connection and database used by every section.
 * @category ui
 */
export function SwitchContext() {
    const {context, setContext, close, selection} = useShell();
    const {height, columns} = useLayout();
    const [profileName, setProfile] = useState<string>();
    const names = withVault((v) => v.names());
    const databases = useLoad(async () => {
        if (!profileName) return [];
        const rows = await queryPostgres(
            {profile: profileName},
            (sql) =>
                sql<
                    {name: string}[]
                >`SELECT datname AS name FROM pg_database WHERE datallowconn AND NOT datistemplate ORDER BY datname`,
        );
        const initial = withVault((v) => v.get(profileName)).database;
        const preferred = profileName === context.profile ? (context.database ?? initial) : initial;
        selection.set("context:" + profileName, preferred);
        return rows.map((row) => row.name);
    }, "databases:" + profileName);
    const width = Math.min(70, columns);
    const back = (input: string) => input === "escape" && setProfile(undefined);
    return (
        <>
            <Panel
                focused
                height={height}
                title={profileName ? "Database on " + profileName : "Switch connection"}
                width={width}>
                {!profileName ? (
                    <List
                        columns={[{title: "Connection", width: 40, value: (name) => name}]}
                        empty="No saved connections"
                        height={height - 4}
                        id="context"
                        items={names}
                        name={(name) => name}
                        onKey={(input, name) => {
                            if (input === "enter") setProfile(name);
                            else if (input === "escape") close();
                        }}
                    />
                ) : (
                    <Box flexDirection="column">
                        {databases.error && <Text color={color.danger}>{databases.error}</Text>}
                        {databases.loading && <Text color={color.dim}>Connecting…</Text>}
                        <List
                            key={profileName + databases.loading}
                            columns={[{title: "Database", width: 40, value: (name) => name}]}
                            empty={databases.data ? "No databases" : ""}
                            height={height - 6}
                            id={"context:" + profileName}
                            items={databases.data ?? []}
                            name={(name) => name}
                            onKey={(input, database) => {
                                if (input === "enter" && database) {
                                    setContext({profile: profileName, database});
                                    close();
                                } else back(input);
                            }}
                        />
                    </Box>
                )}
            </Panel>
            <Keys
                items={[
                    ["↑↓", "select"],
                    ["Enter", profileName ? "switch" : "choose database"],
                    ["/", "filter"],
                    ["Esc", profileName ? "back" : "close"],
                ]}
            />
        </>
    );
}
