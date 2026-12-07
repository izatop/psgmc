# psgmc

Manage PostgreSQL databases, users, and roles from a terminal menu or a script. Save a connection once in the encrypted SQLite vault, then select it by name. PostgreSQL 18 is the primary target. PostgreSQL 17 is also tested.

## Choose a deployment

| If you want to…                                  | Start here                                                            |
| ------------------------------------------------ | --------------------------------------------------------------------- |
| Try psgmc with a new PostgreSQL 18 instance      | [PostgreSQL and psgmc in one Compose project](doc/all-in-one.md)      |
| Manage an existing database from one Docker host | [Standalone Compose](doc/standalone.md)                               |
| Reach databases on different Docker networks     | [Compose network profiles and DNS aliases](doc/networks.md)           |
| Keep the CLI available on a Swarm node           | [Docker Swarm](doc/swarm.md)                                          |
| Use the console on a server with Bun installed   | [Download the latest CLI](doc/binary.md#install-from-github-releases) |
| Install a single executable on a Linux server    | [Build the server binary](doc/binary.md)                              |

[Command reference](doc/commands.md) · [Credentials and recovery](doc/vault.md) · [Container releases](doc/images.md) · [Contributing](CONTRIBUTING.md)
