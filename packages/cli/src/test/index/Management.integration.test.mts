import {expect, test} from "bun:test";
import {randomBytes} from "node:crypto";
import {readFileSync} from "node:fs";

import {SQL} from "bun";

const entry = "/app/psgmc";
const host = process.env.PSGMC_TEST_HOST;
if (!host) throw new Error("Run bun run test:integration to provision an isolated PostgreSQL instance");

function cli(...args: string[]) {
    return invoke(args);
}

function withPassword(value: string, ...args: string[]) {
    return invoke([...args, "--password-stdin"], value);
}

function invoke(args: string[], value?: string) {
    const run = Bun.spawnSync([entry, ...args], {stdin: value === undefined ? "ignore" : Buffer.from(value + "\n")});
    if (run.exitCode) throw new Error(run.stderr.toString().trim() || "CLI failed");
    return JSON.parse(run.stdout.toString());
}

test("manage profiles, database access, users and group membership through CLI and guided menu", async () => {
    const db = "test database";
    const user = 'login "one"';
    const role = "report readers";
    const renamed = "renamed login";
    const profile = ["-p", "cluster"];
    const selected = [...profile, "-d", db];
    const admin = readFileSync("/run/secrets/pg-password", "utf8").trimEnd();
    const initial = randomBytes(32).toString("hex");
    const options = {adapter: "postgres" as const, hostname: host, database: db, ssl: false as const, max: 1};
    const endpoint = ["--host", host!, "--user", "postgres", "--tls", "disable"];

    expect(() => cli("connection", "add", "no-secret", ...endpoint)).toThrow("--password-stdin");
    expect(() => withPassword(initial, "connection", "add", "bad-auth", ...endpoint)).toThrow(/authentication/i);
    expect(() =>
        withPassword(
            initial,
            "connection",
            "add",
            "unreachable",
            "--host",
            "127.0.0.1",
            "--port",
            "1",
            "--user",
            "postgres",
        ),
    ).toThrow(/host=127\.0\.0\.1 port=1 database=postgres tls=verify-full: .*ERR_POSTGRES_CONNECTION_REFUSED/);
    expect(() =>
        withPassword(admin, "connection", "add", "bad-db", ...endpoint, "--database-name", "missing_database"),
    ).toThrow(/does not exist/i);
    expect(cli("connection", "list")).toEqual([]);

    withPassword(admin, "connection", "add", "cluster", ...endpoint);
    expect(() => withPassword(admin, "connection", "add", "cluster", ...endpoint)).toThrow("already exists");
    withPassword(admin, "connection", "replace", "cluster", ...endpoint);
    expect(cli("connection", "list")).toEqual(["cluster"]);

    let transcript = "";
    let entered = false;
    const login = Bun.spawn([entry, "connection", "add", "prompted", ...endpoint], {
        timeout: 5000,
        terminal: {
            data(terminal, bytes) {
                transcript += Buffer.from(bytes).toString();
                if (!entered && transcript.includes("PostgreSQL password")) {
                    entered = true;
                    terminal.write(admin + "\r");
                }
            },
        },
    });

    try {
        expect(await login.exited).toBe(0);
        expect(entered).toBeTrue();
        expect(transcript.includes(admin)).toBeFalse();
        expect(cli("connection", "list")).toContain("prompted");
    } finally {
        login.terminal?.close();
    }

    cli("connection", "remove", "prompted");
    cli(...profile, "database", "add", db);
    {
        await using sql = new SQL({...options, username: "postgres", password: admin});
        const [server] = await sql`SELECT current_setting('server_version_num')::int / 10000 AS major`;
        expect(server.major).toBe(Number(process.env.PSGMC_TEST_MAJOR));

        await sql.unsafe('REVOKE CONNECT ON DATABASE "test database" FROM PUBLIC');
        await sql.unsafe("CREATE SCHEMA accounting");

        withPassword(initial, ...profile, "user", "add", user);
        cli(...profile, "role", "add", role);
        const roleList = () => cli(...profile, "role", "list").roles;
        expect(roleList()).toContainEqual({name: role, login: false, members: []});
        cli(...profile, "role", "grant", role, user);
        expect(roleList()).toContainEqual({name: role, login: false, members: [user]});
        expect(roleList()).toContainEqual({name: user, login: true, members: []});
        expect(cli(...profile, "user", "list").users).toContainEqual({name: user, roles: [role]});
        expect(
            cli(...selected, "user", "list", "--scope", "database").users.map((r: {name: string}) => r.name),
        ).not.toContain(user);

        await sql.unsafe('GRANT CONNECT ON DATABASE "test database" TO "report readers"');
        expect(
            cli(...selected, "user", "list", "--scope", "database").users.map((r: {name: string}) => r.name),
        ).toContain(user);
        const schemaUsers = () => cli(...selected, "user", "list", "--scope", "schema", "--schema", "accounting").users;
        expect(schemaUsers().map((r: {name: string}) => r.name)).not.toContain(user);
        await sql.unsafe('GRANT USAGE ON SCHEMA accounting TO "report readers"');
        const details = cli(...selected, "role", "show", role);
        expect(details.role).toMatchObject({name: role, login: false});
        expect(details.database).toBe(db);
        expect(details.memberships).toContainEqual(expect.objectContaining({role, member: user}));
        expect(cli(...selected, "role", "show", user).memberships).toContainEqual(
            expect.objectContaining({role, member: user}),
        );
        expect(details.grants).toContainEqual({
            kind: "schema",
            object: "accounting",
            privilege: "USAGE",
            grantable: false,
        });
        expect(details.grants).toContainEqual({
            kind: "database",
            object: '"test database"',
            privilege: "CONNECT",
            grantable: false,
        });
        expect(() => cli(...selected, "role", "show", "missing role")).toThrow("Role not found");
        expect(schemaUsers()).toContainEqual({name: user, roles: [role]});
        expect(cli(...selected, "user", "list", "--scope", "schema").schema).toBe("public");

        await using first = new SQL({...options, username: user, password: initial});
        expect((await first`SELECT current_user AS name`)[0].name).toBe(user);
        expect(cli(...profile, "user", "rename", user, renamed)).toEqual({ok: true});
        expect(withPassword(admin, ...profile, "user", "reset-password", renamed)).toEqual({ok: true});
        await using updated = new SQL({...options, username: renamed, password: admin});
        expect((await updated`SELECT current_user AS name`)[0].name).toBe(renamed);
        await using stale = new SQL({...options, username: renamed, password: initial});
        await expect(stale`SELECT 1`).rejects.toThrow();

        const reset = cli(...profile, "user", "reset-password", renamed);
        expect(reset).toEqual({user: renamed, password: expect.stringMatching(/^[0-9a-f]{48}$/)});
        const dsn = `postgres://${encodeURIComponent(renamed)}:${reset.password}@${host}/${encodeURIComponent(db)}`;
        await using generated = new SQL(dsn, {max: 1});
        expect((await generated`SELECT current_user AS name`)[0].name).toBe(renamed);
        expect(() => cli(...profile, "user", "reset-password", role)).toThrow("Login user not found");
        expect(() => cli(...profile, "user", "rename", role, "other name")).toThrow("Login user not found");

        const answers = [
            ["Connection profile", "\r"],
            ["Database override", "\r"],
            ["? name", renamed + "\r"],
            ["Enter the password manually?", "y\r"],
            ["New user password", initial + "\r"],
        ] as const;
        let shown = "";
        let unread = "";
        let answered = 0;
        const guidedReset = Bun.spawn([entry, "user", "reset-password"], {
            timeout: 10000,
            terminal: {
                data(terminal, bytes) {
                    const chunk = Buffer.from(bytes).toString();
                    shown += chunk;
                    unread += chunk;
                    const next = answers[answered];
                    if (next && Bun.stripANSI(unread).includes(next[0])) {
                        answered++;
                        unread = "";
                        terminal.write(next[1]);
                    }
                },
            },
        });

        try {
            expect(await guidedReset.exited).toBe(0);
            expect(answered).toBe(answers.length);
            expect(shown.includes(initial)).toBeFalse();
            await using manual = new SQL({...options, username: renamed, password: initial});
            expect((await manual`SELECT current_user AS name`)[0].name).toBe(renamed);
        } finally {
            guidedReset.terminal?.close();
        }

        const steps = [
            ["Command group", "\x1b[B\r"],
            ["Operation", "\r"],
            ["Connection profile", "\r"],
            ["Database override", "\r"],
            ["? name", "guided database\r"],
        ] as const;
        let output = "";
        let pending = "";
        let step = 0;
        const session = Bun.spawn([entry], {
            timeout: 10000,
            terminal: {
                data(terminal, bytes) {
                    const chunk = Buffer.from(bytes).toString();
                    output += chunk;
                    pending += chunk;
                    const next = steps[step];
                    if (next && Bun.stripANSI(pending).includes(next[0])) {
                        step++;
                        pending = "";
                        terminal.write(next[1]);
                    }
                },
            },
        });

        try {
            expect(await session.exited).toBe(0);
            expect(step).toBe(steps.length);
            expect(output).toContain('"ok": true');
            expect(await sql`SELECT datname FROM pg_database WHERE datname='guided database'`).toHaveLength(1);
        } finally {
            session.terminal?.close();
        }

        cli(...profile, "role", "revoke", role, renamed);
        expect(roleList()).toContainEqual({name: role, login: false, members: []});
        expect(cli(...profile, "user", "list").users).toContainEqual({name: renamed, roles: []});
        cli(...profile, "user", "remove", renamed);
        expect(cli(...profile, "user", "list").users.map((r: {name: string}) => r.name)).not.toContain(renamed);
        expect(() => cli(...profile, "role", "remove", role)).toThrow();
        await sql.unsafe('REVOKE USAGE ON SCHEMA accounting FROM "report readers"');
        await sql.unsafe('REVOKE CONNECT ON DATABASE "test database" FROM "report readers"');
        cli(...profile, "role", "remove", role);
        expect(await sql`SELECT rolname FROM pg_roles WHERE rolname=${role}`).toHaveLength(0);
    }

    cli("connection", "remove", "cluster");
    expect(cli("connection", "list")).toEqual([]);
}, 30000);

test("apply database ownership and read-write privileges to existing and future application objects", async () => {
    const admin = readFileSync("/run/secrets/pg-password", "utf8").trimEnd();
    const password = randomBytes(24).toString("hex");
    const profile = ["-p", "preset-admin"];
    const selected = [...profile, "-d", "inventory"];
    const options = {adapter: "postgres" as const, hostname: host, database: "inventory", ssl: false as const, max: 1};
    withPassword(admin, "connection", "add", "preset-admin", "--host", host!, "--user", "postgres", "--tls", "disable");
    cli(...profile, "database", "add", "inventory");
    await using setup = new SQL({...options, username: "postgres", password: admin});
    await setup.unsafe("CREATE TABLE public.existing (id serial PRIMARY KEY)");
    await setup.unsafe("CREATE ROLE inventory_rw");
    expect(() => cli(...selected, "role", "apply")).toThrow("Conflicting role");
    expect(await setup`SELECT FROM pg_roles WHERE rolname='inventory_migrator'`).toHaveLength(0);
    await setup.unsafe("DROP ROLE inventory_rw");

    const roles = cli(...selected, "role", "apply");
    expect(roles).toMatchObject({database: "inventory", migrator: "inventory_migrator", readWrite: "inventory_rw"});
    expect(cli(...selected, "role", "apply")).toEqual(roles);
    withPassword(password, ...profile, "user", "add", "deployer");
    withPassword(password, ...profile, "user", "add", "webapp");
    cli(...profile, "role", "grant", roles.migrator, "deployer");
    cli(...profile, "role", "grant", roles.readWrite, "webapp");

    await using migration = new SQL({...options, username: "deployer", password});
    await migration.unsafe("SET ROLE inventory_migrator");
    await migration.unsafe("CREATE SCHEMA app");
    await migration.unsafe("CREATE TABLE app.products (id serial PRIMARY KEY)");
    await migration.unsafe("ALTER TABLE app.products ADD COLUMN label text");

    await using app = new SQL({...options, username: "webapp", password});
    expect(await app`INSERT INTO public.existing DEFAULT VALUES RETURNING id`).toHaveLength(1);
    expect(await app`INSERT INTO app.products (label) VALUES ('one') RETURNING id`).toHaveLength(1);
    expect(await app`UPDATE app.products SET label='two' RETURNING label`).toHaveLength(1);
    expect((await app`SELECT label FROM app.products`)[0].label).toBe("two");
    expect(await app`DELETE FROM app.products RETURNING id`).toHaveLength(1);
    await expect(app.unsafe("ALTER TABLE app.products ADD COLUMN denied int")).rejects.toThrow();
    await expect(app.unsafe("CREATE TABLE app.denied (id int)")).rejects.toThrow();
    await expect(app.unsafe("SET ROLE inventory_migrator")).rejects.toThrow();

    expect(
        (await setup`SELECT has_database_privilege('inventory_migrator','postgres','CREATE') AS rights`)[0].rights,
    ).toBeFalse();
}, 30000);
