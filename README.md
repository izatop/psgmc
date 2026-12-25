<div align="center">

# psgmc

**Manage PostgreSQL connections, databases, users and roles from your terminal.**

[![CI](https://github.com/izatop/psgmc/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/izatop/psgmc/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/izatop/psgmc)](https://github.com/izatop/psgmc/releases/latest)
![PostgreSQL 17 and 18](https://img.shields.io/badge/PostgreSQL-17%20%7C%2018-336791)

[Quick start](#quick-start) · [Features](#features) · [Scripting](#scripting) · [Documentation](#documentation) · [Contributing](#contributing)

</div>

![Users section with a list of logins, their roles and the details of the selected login](doc/images/users.png)

psgmc gives you a keyboard-driven interface, `psgmui`, and the same operations as commands with JSON output. It runs in a container next to your databases, so PostgreSQL does not need a public port. Connections are stored in an encrypted vault.

## Features

- **One context for everything.** Pick a connection and database once, and switch with `Ctrl+K`.
- **Users without SQL.** Create, rename and remove logins, change their roles, and reset passwords. Generated passwords come with a ready connection URL.
- **A role template for applications.** One role owns the database and runs migrations, another reads and writes data. Choose either when you create a user.
- **Clear view of access.** See members, attributes and direct grants of any role.
- **Encrypted vault.** Connection profiles, including names and passwords, are encrypted with AES-256-GCM.
- **Scriptable.** Commands print JSON and read passwords from stdin.

## Screenshots

|                                                                                               |                                                                                    |
| --------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| **Create a user with template access**                                                        | **Get the password and connection URL once**                                       |
| ![New user form with a generated password and read and write access](doc/images/new-user.png) | ![Generated password and connection URL for the new user](doc/images/password.png) |
| **Apply the role template to a database**                                                     | **Inspect what a role can do**                                                     |
| ![Templates section describing the migration and read-write roles](doc/images/templates.png)  | ![Roles section with members and direct grants](doc/images/roles.png)              |

## Quick start

You need Docker Compose, OpenSSL and a PostgreSQL server that a container can reach. To try psgmc with a new database instead, follow the [all-in-one example](doc/all-in-one.md).

1. Download the Compose file:

    ```sh
    mkdir psgmc && cd psgmc
    curl -fLO https://raw.githubusercontent.com/izatop/psgmc/main/doc/examples/standalone/compose.yml
    ```

2. Create the vault key. Keep a backup: saved connections cannot be decrypted without it.

    ```sh
    install -d -m 0700 "$HOME/.config/psgmc"
    export PSGMC_KEY_FILE="$HOME/.config/psgmc/master.key"
    (umask 077; set -C; openssl rand 32 > "$PSGMC_KEY_FILE") && chmod 0444 "$PSGMC_KEY_FILE"
    ```

3. Start the container and open the interface:

    ```sh
    docker compose up -d cli
    docker compose exec cli psgmui
    ```

4. Press `n` to add a connection. Then use `1`–`5` to move between sections. The bottom line shows the keys for each view.

New connections use TLS with certificate verification. Choose `disable` only for a server without TLS on a trusted network.

## The application template

| Role                  | Members            | Rights                                             |
| --------------------- | ------------------ | -------------------------------------------------- |
| `<database>_migrator` | Deployment logins  | Owns the database. Creates schemas and objects.    |
| `<database>_rw`       | Application logins | Connects, reads and writes tables, uses sequences. |

Applying the template transfers ownership of the database to the migration role, so psgmui asks you to type the database name. Existing tables keep their owners. Each migration session starts with `SET ROLE <database>_migrator`, so that new objects get the right privileges. See [Applying the application preset](doc/commands.md#applying-the-application-preset).

## Scripting

Database, user and role operations are also available as commands. Select a saved connection with `-p` and, if needed, another database with `-d`:

```sh
docker compose exec -T cli psgmui -p production database list
docker compose exec -T cli psgmui -p production -d billing role apply
printf '%s' "$APP_PASSWORD" |
    docker compose exec -T cli psgmui -p production -d billing user add app_login --access read-write --password-stdin
docker compose exec -T cli psgmui -p production user reset-password app_login
```

Commands return a nonzero exit code on failure. Run `psgmui --help`, or see the [command reference](doc/commands.md).

## Documentation

| Guide                                    | Use it to                                             |
| ---------------------------------------- | ----------------------------------------------------- |
| [Command reference](doc/commands.md)     | Look up commands, options and interface keys.         |
| [All-in-one Compose](doc/all-in-one.md)  | Start PostgreSQL 18 and psgmc together.               |
| [Standalone Compose](doc/standalone.md)  | Manage existing databases from one Docker host.       |
| [Docker networks](doc/networks.md)       | Reach databases in different Compose projects.        |
| [Docker Swarm](doc/swarm.md)             | Run psgmc as a service with a Swarm secret.           |
| [Linux CLI](doc/binary.md)               | Install without Docker.                               |
| [Credentials and recovery](doc/vault.md) | Back up and restore the vault and its key.            |
| [Container image](doc/images.md)         | Choose an image tag and see how images are published. |

## Security

- The vault key never enters the image. Mount it as a Docker secret and back it up separately from the vault volume.
- Anyone who can run `docker exec` on the container can use every saved connection. Treat that access as database administrator access.
- `user reset-password` without an option prints the generated password. Keep it out of CI logs.

## Contributing

[Contributions and development rules](doc/development.md) cover the checkout, local launcher, tests and releases. Integration tests run on PostgreSQL 17 and 18 in disposable containers:

```sh
git clone --recurse-submodules https://github.com/izatop/psgmc.git
cd psgmc
bun install --frozen-lockfile
bun run check && bun test
bun run test:integration
```

Report bugs and suggest changes in [GitHub Issues](https://github.com/izatop/psgmc/issues).
