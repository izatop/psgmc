import {createHash} from "node:crypto";

import type {SQL} from "bun";

import {identifier} from "./index.mjs";

type Conflict = {message: string; rebind: boolean};

function applicationRoleNames(database: string) {
    const prefix =
        !database.startsWith("pg_") && Buffer.byteLength(database + "_migrator") <= 63
            ? database
            : "db_" + createHash("sha256").update(database).digest("hex").slice(0, 32);
    return [
        ["migrator", prefix + "_migrator"],
        ["rw", prefix + "_rw"],
    ] as const;
}

/**
 * Explain which existing roles keep the application preset from being applied to each database.
 * Roles that the preset created for another or a removed database can be rebound.
 * @category postgres
 */
export async function findApplicationConflicts(sql: SQL): Promise<Map<string, Conflict>> {
    const databases: {oid: number; name: string}[] = await sql`SELECT oid, datname AS name FROM pg_database`;
    const roles: {name: string; marker: string | null; elevated: boolean}[] = await sql`
        SELECT rolname AS name, shobj_description(oid, 'pg_authid') AS marker,
               rolcanlogin OR rolsuper OR rolcreaterole OR rolcreatedb OR rolreplication OR rolbypassrls AS elevated
        FROM pg_roles`;
    const conflicts = new Map<string, Conflict>();

    for (const database of databases) {
        const messages: string[] = [];
        let rebind = true;
        for (const [kind, name] of applicationRoleNames(database.name)) {
            const role = roles.find((r) => r.name === name);
            if (!role) continue;
            const [, oid, bound] = role.marker?.match(/^psgmc:application:(\d+):(migrator|rw)$/) ?? [];
            if (role.elevated) {
                messages.push(`${name} can log in or has administrative attributes`);
                rebind = false;
            } else if (bound !== kind) {
                messages.push(`${name} was not created by the application template`);
                rebind = false;
            } else if (oid !== String(database.oid)) {
                const source = databases.find((d) => String(d.oid) === oid);
                messages.push(`${name} is bound to ${source ? "database " + source.name : "a removed database"}`);
            }
        }
        if (messages.length) conflicts.set(database.name, {message: messages.join("; "), rebind});
    }

    return conflicts;
}

/**
 * Apply the database-local application access preset and return the group roles to grant to logins.
 * With `rebind`, take over preset roles that are bound to another or a removed database.
 * @category postgres
 */
export async function applyApplicationRoles(sql: SQL, rebind = false) {
    return sql.begin(async (tx) => {
        await tx.unsafe("SET LOCAL search_path = pg_catalog");
        await tx`SELECT pg_advisory_xact_lock(1347635021, hashtext(current_database()))`;
        const [db] = await tx`SELECT oid, datname FROM pg_database WHERE datname = current_database()`;
        const database: string = db.datname;
        const conflict = (await findApplicationConflicts(tx)).get(database);
        if (conflict && !(rebind && conflict.rebind))
            throw new Error(
                "Conflicting role: " +
                    conflict.message +
                    (conflict.rebind ? `. Use role apply --rebind to bind the template roles to ${database}` : ""),
            );

        const names = applicationRoleNames(database);
        const [[, migrator], [, readWrite]] = names;
        for (const [kind, name] of names) {
            const marker = "psgmc:application:" + db.oid + ":" + kind;
            const [existing] = await tx`SELECT FROM pg_roles WHERE rolname = ${name}`;
            if (!existing) await tx.unsafe("CREATE ROLE " + identifier(name) + " NOLOGIN");
            if (!existing || conflict) await tx.unsafe("COMMENT ON ROLE " + identifier(name) + " IS '" + marker + "'");
        }

        const owner = identifier(migrator);
        const rw = identifier(readWrite);
        await tx.unsafe("ALTER DATABASE " + identifier(database) + " OWNER TO " + owner);
        await tx.unsafe("GRANT CONNECT ON DATABASE " + identifier(database) + " TO " + rw);

        const schemas = await tx`SELECT nspname FROM pg_namespace
            WHERE nspname !~ '^pg_' AND nspname <> 'information_schema' ORDER BY nspname`;
        for (const {nspname} of schemas) {
            const schema = identifier(nspname);
            await tx.unsafe("GRANT USAGE, CREATE ON SCHEMA " + schema + " TO " + owner);
            await tx.unsafe("GRANT ALL PRIVILEGES ON ALL TABLES IN SCHEMA " + schema + " TO " + owner);
            await tx.unsafe("GRANT ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA " + schema + " TO " + owner);
            await tx.unsafe("GRANT EXECUTE ON ALL ROUTINES IN SCHEMA " + schema + " TO " + owner);
            await tx.unsafe("GRANT USAGE ON SCHEMA " + schema + " TO " + rw);
            await tx.unsafe("GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA " + schema + " TO " + rw);
            await tx.unsafe("GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA " + schema + " TO " + rw);
        }

        const defaults = "ALTER DEFAULT PRIVILEGES FOR ROLE " + owner + " GRANT ";
        await tx.unsafe(defaults + "USAGE ON SCHEMAS TO " + rw);
        await tx.unsafe(defaults + "SELECT, INSERT, UPDATE, DELETE ON TABLES TO " + rw);
        await tx.unsafe(defaults + "USAGE, SELECT ON SEQUENCES TO " + rw);

        return {preset: "application", database, migrator, readWrite};
    });
}
