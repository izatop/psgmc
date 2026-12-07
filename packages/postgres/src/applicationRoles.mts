import {createHash} from "node:crypto";

import type {SQL} from "bun";

import {identifier} from "./index.mjs";

/**
 * Apply the database-local application access preset and return the group roles to grant to logins.
 * @category postgres
 */
export async function applyApplicationRoles(sql: SQL) {
    return sql.begin(async (tx) => {
        await tx.unsafe("SET LOCAL search_path = pg_catalog");
        await tx`SELECT pg_advisory_xact_lock(1347635021, hashtext(current_database()))`;
        const [db] = await tx`SELECT oid, datname FROM pg_database WHERE datname = current_database()`;
        const database: string = db.datname;
        const prefix =
            !database.startsWith("pg_") && Buffer.byteLength(database + "_migrator") <= 63
                ? database
                : "db_" + createHash("sha256").update(database).digest("hex").slice(0, 32);
        const migrator = prefix + "_migrator";
        const readWrite = prefix + "_rw";

        for (const [kind, name] of [
            ["migrator", migrator],
            ["rw", readWrite],
        ] as const) {
            const marker = "psgmc:application:" + db.oid + ":" + kind;
            const [existing] = await tx`SELECT shobj_description(oid,'pg_authid') AS marker,
                rolcanlogin OR rolsuper OR rolcreaterole OR rolcreatedb OR rolreplication OR rolbypassrls AS elevated
                FROM pg_roles WHERE rolname = ${name}`;
            if (existing) {
                if (existing.marker !== marker || existing.elevated) throw new Error("Conflicting role: " + name);
                continue;
            }

            await tx.unsafe("CREATE ROLE " + identifier(name) + " NOLOGIN");
            await tx.unsafe("COMMENT ON ROLE " + identifier(name) + " IS '" + marker + "'");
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
