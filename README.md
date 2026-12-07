# psgmc

A guided terminal menu and scriptable CLI for managing external PostgreSQL instances. PostgreSQL 18 is the default. The integration suite also runs on PostgreSQL 17.

## Connect to an external instance

From the repository root, with Docker Compose and the TypeSec submodule available:

```sh
git submodule update --init --recursive
docker compose run --rm --build migrations
docker compose run --rm --build cli connection add
docker compose run --rm cli
```

The one-shot `migrations` container runs the Commander command `init-secrets` and exits. Run it before starting services so Compose can mount the generated files. It creates the vault encryption key at `.artifacts/.secrets/master.key` and preserves it on subsequent runs. For each profile, enter the hostname of your PostgreSQL server, its login and its password. Password input is hidden. Connections default to verified TLS.

Choose a command group and an operation with the arrow keys and Enter. Select a saved profile, then fill in the requested fields. For example, choose **database → add**, select your saved profile, accept the default database and enter **reporting** as the new name. The command runs once and exits. Ctrl+C cancels a prompt.

Use `bin/psgmc` to open the menu, or pass a command such as `bin/psgmc user add`. The launcher loads `compose.yml` first, then any `dist/network-profile-*.yml` overrides in filename order. Use numeric prefixes such as `network-profile-10-dev.yml` and `network-profile-20-extra.yml` when order matters. The launcher also accepts piped input for `--password-stdin`.

For the PostgreSQL service in `~/dev/local-dev`, place the following override in `dist/network-profile-local.yml`. With that stack running, use `bin/psgmc connection add` and enter `postgres` as the host and `5432` as the port. The `dist/` directory is local to each checkout.

```yaml
services:
    cli:
        networks: [default, local-dev]
networks:
    local-dev:
        external: true
        name: dev
```

Password prompts accept the credential for the selected external server. For scripts, supply arguments and flags for JSON output.

```sh
docker compose run --rm -T cli -p reporting-server -d reporting user list --scope database
docker compose run --rm -T cli -p reporting-server role revoke analysts alice
docker compose run --rm -T cli -p reporting-server user change alice --new-name alice_reports
docker compose run --rm -T cli -p reporting-server user remove alice_reports
docker compose run --rm -T cli -p reporting-server role remove analysts
docker compose run --rm -T cli connection list
```

## Connections and credentials

Use `connection add` to create a profile, `connection replace` to replace all its settings and `connection remove` to delete it. Before saving a new profile, `connection add` connects to the configured database and runs `SELECT 1`. Supply the login database with `--database-name`, or override it for an individual command with `-d`. Profile names and settings, including the password, are encrypted together with AES-256-GCM in SQLite. A keyed digest supports lookup by name. The named volume `profiles` persists across CLI invocations. Back up the volume and its 32-byte master key separately. Restoring the profiles requires both.

`PSGMC_KEY_FILE` selects the host path of the vault encryption key. The manager mounts it at `/run/secrets/psgmc-key`.

In a terminal, `connection add` and `connection replace` prompt for the external login password. `user add` prompts for the new PostgreSQL user's password. Use `user change alice --password` to set a new password interactively. For automation, supply UTF-8 input with `--password-stdin` and disable the Compose TTY. For example, if your credential provider passes a password to the shell in `DB_PASSWORD`:

```sh
printf '%s' "$DB_PASSWORD" | docker compose run --rm -T cli connection add reporting-server \
  --host db.example.org --user dbadmin --password-stdin
```

One trailing line ending is removed from piped input. Refresh the profile with `connection replace` after rotating its login password.

## User scopes

| Scope      | Users returned                                                                                       |
| ---------- | ---------------------------------------------------------------------------------------------------- |
| `instance` | All roles with LOGIN on the selected instance.                                                       |
| `database` | Login roles with effective CONNECT on the selected database.                                         |
| `schema`   | Login roles with CONNECT and effective USAGE on the selected schema. Defaults to `current_schema()`. |

Listings show direct role memberships. PostgreSQL evaluates effective privileges, including grants to PUBLIC and inherited privileges. Group roles created by the CLI use NOLOGIN. PostgreSQL enforces permissions and object dependencies when processing changes.

## Development

Locally, Bun runs `packages/cli/src/main.mts` directly. Docker compiles the same entrypoint with `bun build --compile` and starts the resulting `psgmc` executable. The CLI workspace contains Commander commands for connections, databases, users and roles. The PostgreSQL workspace implements database operations, and the vault workspace implements encrypted profile storage and validation with TypeSec pipelines.

```sh
bun install --frozen-lockfile
bun run typesec:api search pipeline
bun run check
bun test
bun run test:integration                # Docker, PostgreSQL 18 then 17
bun run test:docker                     # Unit and integration tests in Docker
PG_MAJOR=18 bun run test:integration    # Primary target only
bin/test-in-docker packages/vault       # Selected tests in Docker
bun run lint
bun fmt --check
```

Integration tests create private temporary secrets, a separate Compose project and a fresh PostgreSQL instance per version.
