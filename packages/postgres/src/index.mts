import type {Profile} from "@psgmc/vault";
import {SQL} from "bun";

import {findApplicationConflicts} from "./applicationRoles.mjs";

export {applyApplicationRoles} from "./applicationRoles.mjs";

/**
 * Quote a PostgreSQL identifier after checking its byte length.
 * @category postgres
 */
export function identifier(value: string) {
    if (!value || value.includes("\0") || Buffer.byteLength(value) > 63)
        throw new Error("Invalid PostgreSQL identifier (1–63 bytes required)");
    return '"' + value.replaceAll('"', '""') + '"';
}

/**
 * Open a PostgreSQL client using the selected profile and optional database override.
 * @category postgres
 */
export function connect(settings: Profile, database?: string) {
    return new SQL({
        adapter: "postgres",
        hostname: settings.host,
        port: settings.port,
        username: settings.user,
        password: settings.password,
        database: database ?? settings.database,
        ssl: settings.tls === "disable" ? false : "verify-full",
        max: 1,
        connectionTimeout: 10,
    });
}

function passwordLiteral(value: string) {
    if (!value || value.includes("\0")) throw new Error("A nonempty password without NUL is required");
    return "E'" + value.replaceAll("\\", "\\\\").replaceAll("'", "''") + "'";
}

/**
 * List instance roles with their login attribute and direct members.
 * @category postgres
 */
export async function listRoles(sql: SQL) {
    const roles = await sql`
        SELECT r.rolname AS name, r.rolcanlogin AS login, ARRAY(
            SELECT DISTINCT member.rolname
            FROM pg_auth_members m
            JOIN pg_roles member ON member.oid = m.member
            WHERE m.roleid = r.oid
            ORDER BY member.rolname
        ) AS members
        FROM pg_roles r
        ORDER BY r.rolname
    `;

    return {roles};
}

/**
 * Describe a role's attributes, direct memberships and recorded object grants in the selected database.
 * @category postgres
 */
export async function showRole(sql: SQL, name: string) {
    const [role] = await sql`
        SELECT rolname AS name, rolcanlogin AS login, rolsuper AS superuser, rolinherit AS inherit,
               rolcreatedb AS create_database, rolcreaterole AS create_role, rolreplication AS replication,
               rolbypassrls AS bypass_rls, rolconnlimit AS connection_limit
        FROM pg_roles WHERE rolname = ${name}
    `;

    if (!role) throw new Error("Role not found: " + name);

    const memberships = await sql`
        SELECT parent.rolname AS role, child.rolname AS member, m.admin_option, m.inherit_option, m.set_option
        FROM pg_auth_members m
        JOIN pg_roles parent ON parent.oid = m.roleid
        JOIN pg_roles child ON child.oid = m.member
        WHERE parent.rolname = ${name} OR child.rolname = ${name}
        ORDER BY parent.rolname, child.rolname, m.grantor
    `;

    const grants = await sql`
        WITH objects(kind, object, acl) AS (
            SELECT 'database', quote_ident(datname), datacl FROM pg_database WHERE datname = current_database()
            UNION ALL
            SELECT 'schema', quote_ident(nspname), nspacl FROM pg_namespace
            UNION ALL
            SELECT CASE WHEN c.relkind = 'S' THEN 'sequence' ELSE 'table' END,
                   format('%I.%I', n.nspname, c.relname), c.relacl
            FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
            UNION ALL
            SELECT 'column', format('%I.%I.%I', n.nspname, c.relname, a.attname), a.attacl
            FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid
            JOIN pg_namespace n ON n.oid = c.relnamespace WHERE a.attacl IS NOT NULL AND NOT a.attisdropped
            UNION ALL
            SELECT 'routine', format('%I.%I(%s)', n.nspname, p.proname, pg_get_function_identity_arguments(p.oid)), p.proacl
            FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
        )
        SELECT kind, object, g.privilege_type AS privilege, g.is_grantable AS grantable
        FROM objects CROSS JOIN LATERAL aclexplode(acl) g
        WHERE g.grantee = (SELECT oid FROM pg_roles WHERE rolname = ${name})
        ORDER BY kind, object, privilege
    `;

    const [context] = await sql`SELECT current_database() AS database`;
    return {role, database: context.database, memberships, grants};
}

/**
 * List login roles and direct memberships at the requested privilege scope.
 * @category postgres
 */
export async function listUsers(sql: SQL, scope: string, schemaName?: string) {
    if (!["instance", "database", "schema"].includes(scope))
        throw new Error("Scope must be instance, database or schema");
    const [context] =
        await sql`SELECT current_database() AS database, coalesce(${schemaName ?? null}::text,current_schema()::text) AS schema`;
    if (scope === "schema") {
        const [found] = await sql`SELECT EXISTS(SELECT FROM pg_namespace WHERE nspname=${context.schema}) AS ok`;
        if (!found.ok) throw new Error("Schema not found");
    }
    const users = await sql`SELECT r.rolname AS name, ARRAY(
    SELECT g.rolname FROM pg_auth_members m JOIN pg_roles g ON g.oid=m.roleid
    WHERE m.member=r.oid ORDER BY g.rolname) AS roles
    FROM pg_roles r WHERE r.rolcanlogin
    AND (${scope}='instance' OR has_database_privilege(r.oid,current_database(),'CONNECT'))
    AND CASE WHEN ${scope}='schema' THEN has_schema_privilege(r.oid,${context.schema}::text,'USAGE') ELSE true END
    ORDER BY r.rolname`;
    return {scope, database: context.database, schema: scope === "schema" ? context.schema : null, users};
}

/**
 * List databases with their owner, size, sessions and application template roles.
 * @category postgres
 */
export async function listDatabases(sql: SQL): Promise<DatabaseInfo[]> {
    const databases: Omit<DatabaseInfo, "conflict">[] = await sql`
        SELECT d.datname AS name, pg_get_userbyid(d.datdba) AS owner,
               CASE WHEN has_database_privilege(d.oid, 'CONNECT')
                    THEN pg_size_pretty(pg_database_size(d.oid)) END AS size,
               (SELECT count(*)::int FROM pg_stat_activity a WHERE a.datid = d.oid) AS sessions,
               (SELECT rolname FROM pg_roles
                WHERE shobj_description(oid, 'pg_authid') = 'psgmc:application:' || d.oid || ':migrator') AS migrator,
               (SELECT rolname FROM pg_roles
                WHERE shobj_description(oid, 'pg_authid') = 'psgmc:application:' || d.oid || ':rw') AS "readWrite"
        FROM pg_database d WHERE d.datallowconn AND NOT d.datistemplate
        ORDER BY d.datname
    `;
    const conflicts = await findApplicationConflicts(sql);
    return databases.map((database) => ({...database, conflict: conflicts.get(database.name) ?? null}));
}

/**
 * Create a database owned by the current login.
 * @category postgres
 */
export async function createDatabase(sql: SQL, name: string) {
    await sql.unsafe("CREATE DATABASE " + identifier(name));
}

/**
 * Describe a connectable database and the roles that the application template created for it.
 * @category postgres
 */
export type DatabaseInfo = {
    name: string;
    owner: string;
    size: string | null;
    sessions: number;
    migrator: string | null;
    readWrite: string | null;
    /** Existing roles that block the application template, and whether `rebind` resolves that. */
    conflict: {message: string; rebind: boolean} | null;
};

/**
 * Name the application template role that a new login joins.
 * @category postgres
 */
export type Access = "migrator" | "read-write";

/**
 * Create a login and optionally add it to an application template role of the selected database.
 * @category postgres
 */
export async function createUser(sql: SQL, name: string, password: string, access?: Access) {
    await sql.begin(async (tx) => {
        await createPrincipal(tx, name, password);
        if (!access) return;

        const [context] = await tx`SELECT current_database() AS database`;
        const database = (await listDatabases(tx)).find((item) => item.name === context.database);
        const role = access === "migrator" ? database?.migrator : database?.readWrite;
        if (!role) throw new Error("Apply the application template to " + context.database + " first");
        await membership(tx, role, name, true);
    });
}

/**
 * Create a login with a password or a NOLOGIN group role.
 * @category postgres
 */
export async function createPrincipal(sql: SQL, name: string, password?: string) {
    const attributes = password === undefined ? "NOLOGIN" : "LOGIN PASSWORD " + passwordLiteral(password);
    await sql.unsafe("CREATE ROLE " + identifier(name) + " " + attributes);
}

async function requireKind(sql: SQL, name: string, login: boolean) {
    const [row] = await sql`SELECT rolcanlogin FROM pg_roles WHERE rolname=${name}`;
    if (!row || row.rolcanlogin !== login) throw new Error(login ? "Login user not found" : "Group role not found");
}

/**
 * Rename a login role.
 * @category postgres
 */
export async function renameUser(sql: SQL, name: string, newName: string) {
    await requireKind(sql, name, true);
    await sql.unsafe("ALTER ROLE " + identifier(name) + " RENAME TO " + identifier(newName));
}

/**
 * Replace the password of an existing login role.
 * @category postgres
 */
export async function resetPassword(sql: SQL, name: string, password: string) {
    await requireKind(sql, name, true);
    await sql.unsafe("ALTER ROLE " + identifier(name) + " PASSWORD " + passwordLiteral(password));
}

/**
 * Drop a principal after checking that it has the expected login attribute.
 * @category postgres
 */
export async function dropPrincipal(sql: SQL, name: string, login: boolean) {
    await requireKind(sql, name, login);
    await sql.unsafe("DROP ROLE " + identifier(name));
}

/**
 * Grant and revoke several direct memberships in one transaction.
 * @category postgres
 */
export async function changeMemberships(sql: SQL, changes: {role: string; user: string; grant: boolean}[]) {
    await sql.begin(async (tx) => {
        for (const {role, user, grant} of changes) {
            await membership(tx, role, user, grant);
        }
    });
}

/**
 * Grant or revoke a direct group membership for a login.
 * @category postgres
 */
export async function membership(sql: SQL, role: string, user: string, grant: boolean) {
    await requireKind(sql, role, false);
    await requireKind(sql, user, true);
    await sql.unsafe(
        grant
            ? "GRANT " + identifier(role) + " TO " + identifier(user)
            : "REVOKE " + identifier(role) + " FROM " + identifier(user),
    );
}
