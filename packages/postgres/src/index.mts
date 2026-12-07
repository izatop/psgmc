import type {Profile} from "@psgmc/vault";
import {SQL} from "bun";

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
 * Rename a login or change its password in one transaction.
 * @category postgres
 */
export async function changeUser(sql: SQL, name: string, newName?: string, password?: string) {
    if (newName === undefined && password === undefined) throw new Error("Specify a new name or password");
    await sql.begin(async (tx) => {
        await requireKind(tx, name, true);
        if (newName !== undefined)
            await tx.unsafe("ALTER ROLE " + identifier(name) + " RENAME TO " + identifier(newName));
        if (password !== undefined)
            await tx.unsafe("ALTER ROLE " + identifier(newName ?? name) + " PASSWORD " + passwordLiteral(password));
    });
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
