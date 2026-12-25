# Command reference

The tables show arguments after the executable. Run `psgmui` inside the container, followed by the arguments shown. Without arguments it opens the [terminal interface](#terminal-interface). For database, user and role commands, put `-p <profile>` (or `--profile <profile>`) before the command group. Add `-d <database>` (or `--database <database>`) to override the profile database for that invocation.

### Terminal interface

The interface shows the current connection and database at the top. Every section works in that context.

| Key                                | Where                                | Action                                                                         |
| ---------------------------------- | ------------------------------------ | ------------------------------------------------------------------------------ |
| `1`–`5`                            | Sections                             | Open Connections, Databases, Users, Roles or Templates.                        |
| `Ctrl+K`                           | Sections                             | Switch the connection and database.                                            |
| `↑` `↓` `PgUp` `PgDn` `Home` `End` | Lists                                | Select a row.                                                                  |
| `/`                                | Lists                                | Filter by name. Enter keeps the filter, Esc clears it.                         |
| `Enter`                            | Connections, Databases               | Use the selected connection or database.                                       |
| `n`                                | Connections, Databases, Users, Roles | Create an item.                                                                |
| `e`                                | Connections                          | Edit the saved settings.                                                       |
| `m`                                | Users, Roles                         | Edit memberships. Space toggles, Enter applies all changes in one transaction. |
| `r` `p`                            | Users                                | Rename the login or reset its password.                                        |
| `.`                                | Roles                                | Show or hide built-in `pg_` roles.                                             |
| `a`                                | Databases, Templates                 | Apply the application template after you type the database name.               |
| `x`                                | Connections, Users, Roles            | Remove the item after a confirmation.                                          |
| `Tab` `←` `→` `Ctrl+S` `Esc`       | Forms                                | Move between fields, choose an option, submit, or cancel.                      |
| `q`                                | Sections                             | Quit. `Ctrl+C` quits from any view.                                            |

A generated password is shown once, with a ready connection URL. `c` and `d` copy them through OSC 52, which works from inside a container when your terminal supports it. When you reset the password of a login that saved connections use on the same host and port, psgmui updates those connections.

### Connections and databases

| Command                     | Options                                                                                                                          | Effect                                                                                                                                                       |
| --------------------------- | -------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `connection list`           |                                                                                                                                  | List saved profile names.                                                                                                                                    |
| `connection add <name>`     | Required: `--host <host> --user <login>`. Optional: `--port <port>`, `--database-name <db>`, `--tls <mode>`, `--password-stdin`. | Connect and execute `SELECT 1` before inserting a new profile. Defaults: port 5432, database `postgres`, TLS `verify-full`. The other TLS mode is `disable`. |
| `connection replace <name>` | Same arguments as `connection add`.                                                                                              | Replace all settings of an existing profile, including its password. Only `add` performs the connection probe.                                               |
| `connection remove <name>`  |                                                                                                                                  | Delete the local vault entry. The external database and login are unaffected.                                                                                |
| `database list`             |                                                                                                                                  | List databases with their owner, size, sessions and application template roles.                                                                              |
| `database add <name>`       |                                                                                                                                  | Create a database on the selected instance using the saved login's permissions.                                                                              |

### Users and roles

| Command                           | Options                                                 | Effect                                                                                                                                                                                                                                                                            |
| --------------------------------- | ------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `user list`                       | `--scope <instance/database/schema>`, `--schema <name>` | Show login roles and their direct memberships. Default `instance` lists all logins; `database` requires effective CONNECT; `schema` also requires effective USAGE on the named schema or `current_schema()`.                                                                      |
| `user add <name>`                 | `--password-stdin`, `--access <migrator/read-write>`    | Create a LOGIN role with a new password. `--access` also adds it to that role of the application template on the selected database, in the same transaction. Apply the template first.                                                                                            |
| `user rename <name> <new-name>`   |                                                         | Rename a login role.                                                                                                                                                                                                                                                              |
| `user reset-password <name>`      | `--password` or `--password-stdin`                      | Set a new password from the hidden prompt or stdin. Without an option, generate a password and print it as JSON. It contains only hexadecimal characters, so it can be pasted into a connection URL (DSN) without escaping.                                                       |
| `user remove <name>`              |                                                         | Drop a login role. PostgreSQL checks ownership and dependencies.                                                                                                                                                                                                                  |
| `role list`                       |                                                         | Show all instance roles, their login attribute and direct members.                                                                                                                                                                                                                |
| `role show <name>`                |                                                         | Show attributes, direct membership in both directions, and direct ACL grants for the selected database, schemas, relations, columns and routines. A membership row means that `member` was granted `role`. Effective rights can also come from ownership, inheritance and PUBLIC. |
| `role add <name>`                 |                                                         | Create a NOLOGIN group role.                                                                                                                                                                                                                                                      |
| `role grant <role> <user>`        |                                                         | Grant the group role to a login.                                                                                                                                                                                                                                                  |
| `role revoke <role> <user>`       |                                                         | Remove that direct membership.                                                                                                                                                                                                                                                    |
| `role remove <name>`              |                                                         | Drop a NOLOGIN group role, subject to PostgreSQL's dependency checks.                                                                                                                                                                                                             |
| `role apply`                      | `--preset application` (default), `--rebind`            | Apply the migration and read-write roles to the selected database. **Transfers database ownership.** `--rebind` takes over template roles bound to another or a removed database. See below.                                                                                      |
| `interactive [group] [operation]` | Alias: `shell`                                          | Open the terminal interface, optionally at the section `connection`, `database`, `user`, `role` or `template`. With both a group and an operation, prompt for that one operation. A bare group or operation does the same when invoked in a terminal.                             |
| `nodemon`                         |                                                         | Keep the container running for `docker exec` sessions.                                                                                                                                                                                                                            |

### Applying the application preset

Example for database `billing`, profile `production` and two existing logins. The administrator needs authority to create roles, transfer the database and grant access to its objects.

| Step                      | Command                                                         | Result                                                                                                                                         |
| ------------------------- | --------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| Apply the preset          | `psgmui -p production -d billing role apply`                    | Creates or updates the two NOLOGIN roles in one transaction. Use the exact role names returned in JSON. Conflicting role names cause an error. |
| Authorize deployment      | `psgmui -p production role grant billing_migrator deploy_login` | The migration role owns `billing` and can create schemas and application objects.                                                              |
| Authorize the application | `psgmui -p production role grant billing_rw app_login`          | Grants membership in the database's read-write role.                                                                                           |
| Run migrations            | `SET ROLE billing_migrator;`                                    | Execute this SQL at the start of **each migration database session**. Objects created by the migrator receive its default privileges.          |

Read-write access covers CONNECT, schema USAGE, SELECT/INSERT/UPDATE/DELETE on tables, and SELECT/USAGE on sequences in existing non-system schemas. Default privileges cover future schemas, tables and sequences created by the migrator. Other creators have independent defaults. Row-level security still applies.

Existing objects keep their owners. For example, if a migration must alter a legacy table, its owner or an administrator can explicitly transfer it with `ALTER TABLE public.invoices OWNER TO billing_migrator;`.

### Replacing a database that uses the preset

The template roles are bound to one database by its internal identifier (OID), not by its name. If you rename a database and create or restore another one under the old name, the roles stay bound to the original. `database list` then reports a `conflict`, the interface shows `conflict` in Templates, and `role apply` stops with the name of the database that holds the roles.

Run `psgmui -p production -d billing role apply --rebind`, or press `a` in Templates and confirm. The roles keep their members and their rights in other databases, and the new database receives the preset privileges. Roles that can log in, have administrative attributes or were not created by psgmui are never taken over.
