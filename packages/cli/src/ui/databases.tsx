import {applyApplicationRoles, type DatabaseInfo, identifier, listDatabases} from "@psgmc/postgres";
import {Box, Text} from "ink";
import {useState} from "react";

import {queryPostgres, withVault} from "../io.mjs";
import {Confirm, Form} from "./form.jsx";
import {Facts, List, Message, Page, Panel, useLayout, useLoad, useShell} from "./shell.jsx";
import {clean, color} from "./theme.mjs";

function NewDatabase() {
    const {context, close, selection} = useShell();
    return (
        <Form
            actions={[
                {
                    label: "Create database",
                    run: async (values) => {
                        await queryPostgres(context, async (sql) => {
                            await sql.unsafe("CREATE DATABASE " + identifier(values.name!));
                        });
                        selection.set("databases", values.name!);
                        close("Created database " + values.name);
                    },
                },
                {label: "Cancel", run: async () => close()},
            ]}
            fields={[{name: "name", label: "Database name"}]}
            note={<Text color={color.dim}>The current login becomes the owner until a template is applied.</Text>}
            title="New database"
        />
    );
}

function templateState(database: DatabaseInfo) {
    if (database.conflict) return "conflict";
    return database.migrator ? "application" : "none";
}

function TemplateDetails({database}: {database: DatabaseInfo}) {
    const {conflict} = database;
    const applied = !conflict && !!database.migrator && !!database.readWrite;
    const roles: [string, string][] = [
        [
            database.migrator ?? "{database}_migrator",
            "Owns the database. Creates schemas and objects, runs migrations.",
        ],
        [
            database.readWrite ?? "{database}_rw",
            "Connects, reads and writes tables, uses sequences. Gets the same rights on objects that the migration role creates later.",
        ],
    ];
    return (
        <Panel grow title="application">
            <Text color={applied ? color.ok : color.warn}>
                {applied
                    ? "✓ Applied to " + clean(database.name)
                    : "Not applied to " +
                      clean(database.name) +
                      (conflict && !conflict.rebind ? "." : ". Press a to apply.")}
            </Text>
            {conflict && (
                <Text color={color.warn}>
                    {clean(conflict.message)}.{" "}
                    {conflict.rebind
                        ? "This happens when a database is replaced or restored. Applying binds the roles to this database."
                        : "Rename or change the role before you apply the template."}
                </Text>
            )}
            {roles.map(([name, text]) => (
                <Box key={name} flexDirection="column" marginTop={1}>
                    <Text bold color={color.focus}>
                        {clean(name)}
                    </Text>
                    <Text color={color.text}>{text}</Text>
                </Box>
            ))}
            <Box marginTop={1}>
                <Text color={color.dim}>
                    Both are group roles without login. Choose one when you create a user, or add members in section 4.
                </Text>
            </Box>
        </Panel>
    );
}

/**
 * Manage databases, or the application template applied to them.
 * @category ui
 */
export function Databases({templates = false}: {templates?: boolean}) {
    const {context, setContext, open, close, go, globalKey, selection} = useShell();
    const {wide, listHeight} = useLayout();
    const [revision, reload] = useState(0);
    const [selected, select] = useState<DatabaseInfo>();
    const {data, error} = useLoad(
        () => queryPostgres(context, listDatabases),
        [context.profile, context.database, revision].join("\0"),
    );
    const title = (templates ? "Role template by database on " : "Databases on ") + context.profile;
    if (error) return <Message onRetry={() => reload((n) => n + 1)} text={error} title={title} tone={color.danger} />;
    if (!data) return <Message text="Loading…" title={title} />;

    if (!selection.has("databases")) {
        const initial = context.database ?? withVault((v) => v.get(context.profile!)).database;
        selection.set("databases", initial);
    }

    const apply = (item: DatabaseInfo) =>
        open(
            <Confirm
                label={item.conflict?.rebind ? "Rebind and apply" : "Apply template"}
                run={async () => {
                    const target = {...context, database: item.name};
                    const roles = await queryPostgres(target, (sql) =>
                        applyApplicationRoles(sql, item.conflict?.rebind),
                    );
                    close(`Applied application: ${roles.migrator}, ${roles.readWrite}`);
                }}
                text={
                    item.conflict?.rebind
                        ? `${clean(item.conflict.message)}.\nThe roles keep their members and become the template roles of ${clean(item.name)}. Their rights in other databases stay.\nEverything runs in one transaction.`
                        : item.migrator
                          ? "Repeats the template: missing privileges on existing schemas, tables and sequences are granted again. Existing objects keep their owners."
                          : `Ownership of ${clean(item.name)} moves from ${clean(item.owner)} to a new migration role. Existing tables keep their owners.\nEverything runs in one transaction.`
                }
                title={`Apply application to ${clean(item.name)} on ${clean(context.profile!)}?`}
                typed={item.name}
            />,
        );
    const onKey = (input: string, item: DatabaseInfo | undefined) => {
        if (item && (input === "a" || (templates && input === "enter"))) apply(item);
        else if (item && input === "enter") {
            setContext({...context, database: item.name});
            go("user");
        } else if (input === "n" && !templates) open(<NewDatabase />);
        else globalKey(input);
    };
    return (
        <Page
            detail={
                selected &&
                (templates ? (
                    <TemplateDetails database={selected} />
                ) : (
                    <Panel grow title={selected.name}>
                        <Facts
                            items={[
                                ["Owner", selected.owner],
                                ["Size", selected.size ?? "no access"],
                                ["Sessions", String(selected.sessions)],
                                ["Template", templateState(selected)],
                                ["Migration role", selected.migrator],
                                ["Read-write role", selected.readWrite],
                            ]}
                        />
                    </Panel>
                ))
            }
            keys={[
                ...((templates
                    ? [["a", "apply"]]
                    : [
                          ["Enter", "use"],
                          ["n", "new"],
                          ["a", "apply template"],
                      ]) as [string, string][]),
                ["/", "filter"],
                ["Ctrl+K", "switch context"],
                ["q", "quit"],
            ]}
            list={
                <Panel focused height={listHeight} title={title} width={wide ? 58 : undefined}>
                    <List
                        columns={[
                            {title: "Database", width: 20, value: (item) => item.name},
                            {title: "Owner", width: 16, value: (item) => item.owner, dim: true},
                            templates
                                ? {
                                      title: "Template",
                                      width: 11,
                                      value: templateState,
                                      dim: true,
                                  }
                                : {title: "Size", width: 10, value: (item) => item.size ?? "?", right: true},
                        ]}
                        empty="No databases"
                        height={listHeight - 4}
                        id="databases"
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
