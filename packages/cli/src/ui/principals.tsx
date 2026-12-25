import {
    type Access,
    changeMemberships,
    createPrincipal,
    createUser,
    dropPrincipal,
    listDatabases,
    listRoles,
    renameUser,
    resetPassword,
    showRole,
} from "@psgmc/postgres";
import {Box, Text, useInput, useStdout} from "ink";
import {useState} from "react";

import {type Context, generatePassword, queryPostgres, withVault} from "../io.mjs";
import {Confirm, type Field, Form} from "./form.jsx";
import {Facts, Keys, List, Message, Page, Panel, useLayout, useLoad, useShell} from "./shell.jsx";
import {clean, color, fit} from "./theme.mjs";

type Principal = {name: string; login: boolean; members: string[]};
type Grant = {kind: string; object: string; privilege: string};

/**
 * Build a connection URL that keeps the endpoint and TLS mode of the current profile.
 * @category ui
 */
export function connectionUrl(context: Context, user: string, password: string) {
    const settings = withVault((v) => v.get(context.profile!));
    const host = settings.host.includes(":") ? "[" + settings.host + "]" : settings.host;
    const database = encodeURIComponent(context.database ?? settings.database);
    const login = encodeURIComponent(user) + ":" + encodeURIComponent(password);
    return `postgresql://${login}@${host}:${settings.port}/${database}?sslmode=${settings.tls}`;
}

/** Keep saved profiles usable after psgmui changes the login that they connect with. */
function updateProfiles(context: Context, user: string, change: {user?: string; password?: string}) {
    return withVault((v) => {
        const current = v.get(context.profile!);
        const names = v.names().filter((name) => {
            const saved = v.get(name);
            return saved.host === current.host && saved.port === current.port && saved.user === user;
        });
        for (const name of names) v.save(name, {...v.get(name), ...change}, true);
        return names.length ? ". Updated saved connections: " + names.join(", ") : "";
    });
}

function Secret({user, password, summary}: {user: string; password: string; summary: string}) {
    const {context, close} = useShell();
    const {height} = useLayout();
    const {stdout} = useStdout();
    const [copied, setCopied] = useState("");
    const url = connectionUrl(context, user, password);
    const copy = (label: string, value: string) => {
        // OSC 52 asks the terminal outside the container to fill its clipboard.
        stdout.write("\u001b]52;c;" + Buffer.from(value).toString("base64") + "\u0007");
        setCopied(label + " sent to the terminal clipboard. If it did not arrive, select the text above.");
    };
    useInput((input, key) => {
        if (key.return || key.escape) close(summary);
        else if (input === "c") copy("Password", password);
        else if (input === "d") copy("Connection URL", url);
    });

    return (
        <>
            <Panel height={height} title={user + " is ready"} tone={color.ok}>
                <Text color={color.ok}>{"✓ " + clean(summary)}</Text>
                <Box flexDirection="column" marginY={1}>
                    <Text color={color.dim}>Password</Text>
                    <Text bold color={color.text}>
                        {password}
                    </Text>
                </Box>
                <Text color={color.dim}>Connection URL</Text>
                <Text color={color.text} wrap="hard">
                    {url}
                </Text>
                <Box marginTop={1}>
                    <Text color={color.dim}>The password is shown only here. If you lose it, reset it again.</Text>
                </Box>
                {copied && <Text color={color.ok}>{copied}</Text>}
            </Panel>
            <Keys
                items={[
                    ["c", "copy password"],
                    ["d", "copy URL"],
                    ["Enter", "close"],
                ]}
            />
        </>
    );
}

const passwordFields: Field[] = [
    {
        name: "mode",
        label: "Password",
        choices: [
            {value: "generate", label: "generate"},
            {value: "type", label: "type"},
        ],
    },
    {name: "password", label: "New password", secret: true, when: (values) => values.mode === "type"},
];

function NewUser({database}: {database: string}) {
    const {context, open, close, selection} = useShell();
    const roles = useLoad(async () => {
        const items = await queryPostgres(context, listDatabases);
        return items.find((item) => item.name === database);
    }, "access");
    if (roles.error) return <Message text={roles.error} title="New user" tone={color.danger} />;
    if (roles.loading) return <Message text="Reading template roles…" title="New user" />;

    const {migrator, readWrite} = roles.data ?? {};
    const choices = [{value: "", label: "none"}];
    if (readWrite) choices.push({value: "read-write", label: "read and write"});
    if (migrator) choices.push({value: "migrator", label: "migrations"});
    return (
        <Form
            actions={[
                {
                    label: "Create user",
                    run: async (values) => {
                        const generated = values.mode === "generate";
                        const password = generated ? generatePassword() : values.password!;
                        const access = (values.access || undefined) as Access | undefined;
                        await queryPostgres(context, (sql) => createUser(sql, values.name!, password, access));
                        const role = access === "migrator" ? migrator : readWrite;
                        const summary = "Created " + values.name + (access ? " with role " + role : "");
                        selection.set("users", values.name!);
                        if (generated) open(<Secret password={password} summary={summary} user={values.name!} />);
                        else close(summary);
                    },
                },
                {label: "Cancel", run: async () => close()},
            ]}
            fields={[
                {name: "name", label: "Login name"},
                ...passwordFields,
                {name: "access", label: "Template access", choices},
            ]}
            note={
                <Text color={color.dim}>
                    {migrator || readWrite
                        ? `Template: application on ${clean(database)}.\nread and write: work with data through ${clean(readWrite ?? "")}.\nmigrations: own the database and change its schema through ${clean(migrator ?? "")}.`
                        : `The application template is not applied to ${clean(database)}.\nApply it in section 5 to offer its roles here.`}
                </Text>
            }
            title="New user"
        />
    );
}

function Rename({name}: {name: string}) {
    const {context, close, selection} = useShell();
    return (
        <Form
            actions={[
                {
                    label: "Rename",
                    run: async (values) => {
                        await queryPostgres(context, (sql) => renameUser(sql, name, values.name!));
                        const updated = updateProfiles(context, name, {user: values.name!});
                        selection.set("users", values.name!);
                        close(`Renamed ${name} to ${values.name}${updated}`);
                    },
                },
                {label: "Cancel", run: async () => close()},
            ]}
            fields={[{name: "name", label: "New name", value: name}]}
            note={<Text color={color.dim}>Applications that use this login need the new name.</Text>}
            title={"Rename " + name}
        />
    );
}

function ResetPassword({name}: {name: string}) {
    const {context, open, close} = useShell();
    return (
        <Form
            actions={[
                {
                    label: "Reset password",
                    run: async (values) => {
                        const generated = values.mode === "generate";
                        const password = generated ? generatePassword() : values.password!;
                        await queryPostgres(context, (sql) => resetPassword(sql, name, password));
                        const summary = "Password replaced" + updateProfiles(context, name, {password});
                        if (generated) open(<Secret password={password} summary={summary} user={name} />);
                        else close(summary);
                    },
                },
                {label: "Cancel", run: async () => close()},
            ]}
            fields={passwordFields}
            note={<Text color={color.dim}>Open sessions continue. New connections need the new password.</Text>}
            title={"Reset password of " + name}
        />
    );
}

function NewRole() {
    const {context, close, selection} = useShell();
    return (
        <Form
            actions={[
                {
                    label: "Create role",
                    run: async (values) => {
                        await queryPostgres(context, (sql) => createPrincipal(sql, values.name!));
                        selection.set("roles", values.name!);
                        close("Created role " + values.name);
                    },
                },
                {label: "Cancel", run: async () => close()},
            ]}
            fields={[{name: "name", label: "Role name"}]}
            note={<Text color={color.dim}>A group role cannot log in. Users receive its privileges as members.</Text>}
            title="New group role"
        />
    );
}

/** Edit direct memberships from either side: the roles of a user or the members of a role. */
function Memberships({principal, all}: {principal: Principal; all: Principal[]}) {
    const {context, close} = useShell();
    const {height, columns} = useLayout();
    const user = principal.login;
    const belongs = (item: Principal) =>
        user ? item.members.includes(principal.name) : principal.members.includes(item.name);
    const options = all
        .filter((item) => item.login !== principal.login)
        .toSorted((a, b) => Number(belongs(b)) - Number(belongs(a)));
    const [changed, setChanged] = useState<string[]>([]);
    const [error, setError] = useState("");
    const [busy, setBusy] = useState(false);
    const apply = async () => {
        if (!changed.length) return close();
        setBusy(true);
        const changes = options
            .filter((item) => changed.includes(item.name))
            .map((item) => ({
                role: user ? item.name : principal.name,
                user: user ? principal.name : item.name,
                grant: !belongs(item),
            }));
        try {
            await queryPostgres(context, (sql) => changeMemberships(sql, changes));
            close(`Changed ${changes.length} membership${changes.length > 1 ? "s" : ""} of ${principal.name}`);
        } catch (failure) {
            setError(clean(failure instanceof Error ? failure.message : String(failure)));
            setBusy(false);
        }
    };
    return (
        <>
            <Panel
                focused
                height={height}
                title={(user ? "Roles of " : "Members of ") + principal.name}
                width={Math.min(80, columns)}>
                <List
                    columns={[
                        {
                            title: "Member",
                            width: 6,
                            value: (item) => {
                                if (changed.includes(item.name)) return belongs(item) ? "[-]" : "[+]";
                                return belongs(item) ? "[x]" : "[ ]";
                            },
                        },
                        {title: user ? "Group role" : "Login", width: 44, value: (item) => item.name},
                    ]}
                    empty={user ? "No group roles" : "No logins"}
                    height={height - 6}
                    id="memberships"
                    items={options}
                    name={(item) => item.name}
                    onKey={(input, item) => {
                        if (busy) return;
                        if (input === "escape") close();
                        else if (input === "enter") void apply();
                        else if (input === " " && item) {
                            setChanged((names) =>
                                names.includes(item.name)
                                    ? names.filter((name) => name !== item.name)
                                    : [...names, item.name],
                            );
                        }
                    }}
                />
                {error && <Text color={color.danger}>{error}</Text>}
            </Panel>
            <Keys
                items={[
                    ["Space", "toggle"],
                    ["Enter", busy ? "applying…" : changed.length ? `apply ${changed.length}` : "close"],
                    ["/", "filter"],
                    ["Esc", "discard"],
                ]}
            />
        </>
    );
}

function Details({principal, height}: {principal: Principal; height: number}) {
    const {context} = useShell();
    const {name} = principal;
    const {data, error} = useLoad(
        () => queryPostgres(context, (sql) => showRole(sql, name)),
        [context.profile, context.database, name].join("\0"),
        150,
    );
    if (error || !data) {
        return (
            <Panel grow title={name} tone={error ? color.danger : undefined}>
                <Text color={error ? color.danger : color.dim}>{error ?? "Loading…"}</Text>
            </Panel>
        );
    }

    const {role} = data;
    const attributes = [
        ["superuser", role.superuser],
        ["create databases", role.create_database],
        ["create roles", role.create_role],
        ["replication", role.replication],
        ["bypass row security", role.bypass_rls],
    ].flatMap(([label, on]) => (on ? [label] : []));
    const parents = data.memberships
        .filter((m: {member: string}) => m.member === name)
        .map((m: {role: string}) => m.role);
    const objects = new Map<string, string[]>();
    for (const {kind, object, privilege} of data.grants as Grant[]) {
        if (/^(pg_catalog|information_schema)\b/.test(object)) continue;
        const label = kind + " " + object;
        objects.set(label, [...(objects.get(label) ?? []), privilege]);
    }

    const rows = [...objects];
    const room = Math.max(1, height - 12);
    return (
        <Panel grow title={name}>
            <Facts
                items={[
                    ["Can log in", role.login ? "yes" : "no"],
                    ["Attributes", attributes.join(", ")],
                    ["Connection limit", role.connection_limit < 0 ? "none" : String(role.connection_limit)],
                    ["Member of", parents.join(", ")],
                    ...(role.login ? [] : [["Members", principal.members.join(", ")] as [string, string]]),
                ]}
            />
            <Box flexDirection="column" marginTop={1}>
                <Text bold color={color.dim} wrap="truncate">
                    {"Direct grants in " + clean(data.database)}
                </Text>
                {!rows.length && <Text color={color.dim}>none</Text>}
                {rows.slice(0, room).map(([label, privileges]) => (
                    <Text key={label} wrap="truncate">
                        <Text color={color.text}>{fit(label, 30) + " "}</Text>
                        <Text color={color.dim}>{privileges.join(", ")}</Text>
                    </Text>
                ))}
                {rows.length > room && <Text color={color.dim}>{`and ${rows.length - room} more objects`}</Text>}
            </Box>
        </Panel>
    );
}

/**
 * Manage login users or group roles of the current server.
 * @category ui
 */
export function Principals({kind}: {kind: "user" | "role"}) {
    const {context, open, close, globalKey} = useShell();
    const {wide, listHeight, height} = useLayout();
    const [revision, reload] = useState(0);
    const [builtIn, setBuiltIn] = useState(false);
    const [selected, select] = useState<Principal>();
    const users = kind === "user";
    const {data, error} = useLoad(
        async () => (await queryPostgres(context, listRoles)).roles as Principal[],
        [kind, context.profile, context.database, revision].join("\0"),
    );
    const title = (users ? "Users on " : "Group roles on ") + context.profile;
    if (error) return <Message onRetry={() => reload((n) => n + 1)} text={error} title={title} tone={color.danger} />;
    if (!data) return <Message text="Loading…" title={title} />;

    const items = data.filter((item) => item.login === users && (builtIn || !item.name.startsWith("pg_")));
    const roles = (item: Principal) => data.filter((role) => role.members.includes(item.name)).map((role) => role.name);
    const database = context.database ?? withVault((v) => v.get(context.profile!)).database;
    const onKey = (input: string, item: Principal | undefined) => {
        if (input === "n") open(users ? <NewUser database={database} /> : <NewRole />);
        else if (input === "." && !users) setBuiltIn(!builtIn);
        else if (item && input === "m") open(<Memberships all={data} principal={item} />);
        else if (item && users && input === "r") open(<Rename name={item.name} />);
        else if (item && users && input === "p") open(<ResetPassword name={item.name} />);
        else if (item && input === "x") {
            open(
                <Confirm
                    label={"Remove " + item.name}
                    run={async () => {
                        await queryPostgres(context, (sql) => dropPrincipal(sql, item.name, users));
                        close("Removed " + item.name);
                    }}
                    text="PostgreSQL refuses to remove a role that owns objects or has privileges on them."
                    title={`Remove ${clean(item.name)} from ${clean(context.profile!)}?`}
                />,
            );
        } else globalKey(input);
    };
    return (
        <Page
            detail={selected && <Details height={wide ? height : height - listHeight} principal={selected} />}
            keys={[
                ["n", "new"],
                ["m", users ? "roles" : "members"],
                ...((users
                    ? [
                          ["r", "rename"],
                          ["p", "password"],
                      ]
                    : [[".", builtIn ? "hide built-in" : "show built-in"]]) as [string, string][]),
                ["x", "remove"],
                ["/", "filter"],
                ["Ctrl+K", "switch"],
                ["q", "quit"],
            ]}
            list={
                <Panel focused height={listHeight} title={title} width={wide ? 58 : undefined}>
                    <List
                        columns={[
                            {title: users ? "Login" : "Role", width: 24, value: (item) => item.name},
                            {
                                title: users ? "Member of" : "Members",
                                width: 26,
                                value: (item) => (users ? roles(item) : item.members).join(", ") || "none",
                                dim: true,
                            },
                        ]}
                        empty={users ? "No logins" : "No group roles. Press n, or apply a template in section 5."}
                        height={listHeight - 4}
                        id={users ? "users" : "roles"}
                        items={items}
                        name={(item) => item.name}
                        onChange={select}
                        onKey={onKey}
                    />
                </Panel>
            }
        />
    );
}
