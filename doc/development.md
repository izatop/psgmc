# Contributions and development rules

## Publish a CLI release

Run `bin/release` from the repository root. A new release requires a clean `main` at the same commit as `origin/main`.

| Task                                        | Command                                                                           |
| ------------------------------------------- | --------------------------------------------------------------------------------- |
| Release an exact version                    | `bin/release 0.1.0 "Initial CLI release"`                                         |
| Bump the current version                    | `bin/release patch "Fix connection handling"` (also supports `minor` and `major`) |
| Point the release branch at an existing tag | `bin/release v0.1.0`                                                              |

Bun updates the root package version, commits it, and creates a stable tag. The script pushes `main`, the tag, and the `release` branch atomically. A new tag triggers the [CI workflow](../.github/workflows/ci.yml), which publishes the tested executables and checksums to GitHub Releases and the [versioned container image](images.md) to GHCR. Selecting an already published tag moves the branch pointer only. To retry a failed publication for that tag, rerun the failed workflow in Actions. The [installation guide](binary.md) links to the latest release asset.

The release notes list the commits since the previous tag, grouped by their Conventional Commits type: `feat`, `fix`, `docs` and everything else. Mark an incompatible change with `!`, as in `feat!: rename the command`, to list it first. The release description becomes the opening line. Preview the notes for an existing tag with `bin/release-notes v0.3.0`.

Follow the [engineering and code style rules](../AGENTS.md) when changing the project. The [command reference](commands.md) covers the operations available through the local launcher.

## Local operation with bin/psgmc

Run these commands from the checkout with Git, Bash and Docker Compose available. PostgreSQL must be reachable **from the CLI container**.

| Step                     | Command                                        | When to use it                                                                                                                         |
| ------------------------ | ---------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| Fetch TypeSec            | `git submodule update --init --recursive`      | After cloning or updating the checkout.                                                                                                |
| Initialize the vault key | `docker compose run --rm --build migrations`   | Before the first CLI run. The one-shot `init-secrets` migration creates the missing key and preserves an existing one.                 |
| Build the CLI image      | `docker compose build cli`                     | On first use and after changing or updating the source.                                                                                |
| Save a connection        | `bin/psgmc connection add`                     | Follow the prompts for profile name, host, login, connection options and password.                                                     |
| Open the interface       | `bin/psgmc`                                    | Work with connections, databases, users, roles and templates until you quit. See the [interface keys](commands.md#terminal-interface). |
| Run a command directly   | `bin/psgmc -p production -d billing role list` | Select a saved connection and optional database override. Management commands print JSON and return a nonzero exit code on failure.    |
| Inspect usage            | `bin/psgmc user reset-password --help`         | Append `--help` to any group or command.                                                                                               |

The launcher starts a disposable container with `docker compose run --rm`, forwards arguments and disables TTY allocation for pipes. The named volume `profiles` outlives each invocation. The wrapper loads `compose.yml` first and then `dist/network-profile-*.yml` in filename order. Use names such as `network-profile-10-dev.yml` and `network-profile-20-extra.yml` to control precedence.

For the PostgreSQL service in `~/dev/local-dev`, create `dist/network-profile-local.yml` in the checkout. This attaches the CLI to the existing Docker network `dev`. With that stack running, enter host `postgres` and port `5432`. Choose `disable` for TLS if that local server has TLS disabled. The default for a new profile is `verify-full`.

```yaml
services:
    cli:
        networks: [default, local-dev]
networks:
    local-dev:
        external: true
        name: dev
```

## Operating a persistent container

The CLI image installs `psgmc` in `/usr/local/bin`, with `cli` as an alias. Its default command opens the terminal interface. Use `nodemon` as the image command to keep a container available for repeated exec sessions. It runs without a terminal and exits cleanly on SIGTERM or SIGINT.

| Task                      | Command                                                               | Behavior                                                                                                                                                                                                      |
| ------------------------- | --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Start a named console     | `docker compose run --rm --build -d --name psgmc-console cli nodemon` | Uses the Compose vault volume and key. For local-dev networking, insert `-f compose.yml -f dist/network-profile-local.yml` immediately after `docker compose`. Raw Compose commands need their own overrides. |
| Open the interface        | `docker exec -it psgmc-console psgmc`                                 | Allocates the terminal that the interface needs.                                                                                                                                                              |
| Run a scripted command    | `docker exec psgmc-console psgmc -p production -d billing role list`  | Writes JSON to stdout; the container stays up after the command.                                                                                                                                              |
| Work inside the container | `docker exec -it psgmc-console sh`                                    | At the shell prompt, run `psgmc` or, for example, `psgmc connection list`.                                                                                                                                    |
| Stop the console          | `docker stop psgmc-console`                                           | Stops the resident process. The named vault volume persists.                                                                                                                                                  |
| Update the console        | `docker stop psgmc-console`, then repeat the start command            | The replacement container uses the rebuilt image.                                                                                                                                                             |

### Local credentials and automation

The migrations container writes the vault key to `.artifacts/.secrets/master.key`. Set `PSGMC_ARTIFACTS_DIR` to change the artifacts directory or `PSGMC_KEY_FILE` to mount an existing key in the CLI. Keep the original key when reusing the `profiles` volume.

When piping a password, `bin/psgmc` handles TTY detection. For a one-shot raw Compose invocation, use `docker compose run --rm -T cli`.

```sh
printf '%s' "$DB_PASSWORD" | bin/psgmc connection add production --host db.example.org --user dbadmin --password-stdin
```

## Development and verification

Use the Bun version from `packageManager` in `package.json`. Bun runs the source directly with `NODE_ENV=development bun packages/cli/src/main.mts`. `NODE_ENV` is required. The compiled executables always use `production`. Docker compiles the same entrypoint to machine code with `bun build --compile --aot`, an experimental Bun mode that cannot cross-compile. `bin/build-binary` omits `--aot`, so it can build the release executables for both architectures on any machine. Workspaces separate the Commander commands and Ink interface, PostgreSQL operations, the encrypted vault and key initialization. Ink imports `react-devtools-core` statically, so `bun build` needs this development dependency even though the application does not use it.

| Command                                             | Purpose                                                                      |
| --------------------------------------------------- | ---------------------------------------------------------------------------- |
| `bun install --frozen-lockfile`                     | Install workspace dependencies.                                              |
| `bun run typesec:api search pipeline`               | Search the vendored TypeSec API.                                             |
| `bun run check`                                     | Type-check all workspace packages.                                           |
| `bun test`                                          | Run unit tests.                                                              |
| `bin/test-in-docker .integration.test.`             | Run integration tests in isolated Docker projects on PostgreSQL 18, then 17. |
| `bun run test:docker`                               | Run unit and integration tests in Docker.                                    |
| `PG_MAJOR=18 bin/test-in-docker .integration.test.` | Run only the PostgreSQL 18 integration suite.                                |
| `bin/test-in-docker packages/vault`                 | Test a selected path inside Docker.                                          |
| `bun run lint` / `bun fmt --check`                  | Check lint rules and formatting.                                             |
