# Run PostgreSQL and psgmc together

Use this example to create a PostgreSQL 18 instance, save its connection, and inspect its roles. You need Docker Compose, OpenSSL, and a [CLI image](images.md). The two services share a private project network. PostgreSQL does not publish a host port.

1. Copy [compose.yml](examples/all-in-one/compose.yml) into a new directory and open a shell there.
2. [Prepare the vault key](standalone.md#prepare-the-vault-key) and keep `PSGMC_KEY_FILE` exported in that shell.
3. Create the separate database password file below. For a new database, the PostgreSQL image uses this secret to initialize the `postgres` login.

```sh
export PG_PASSWORD_FILE="$HOME/.config/psgmc/example-postgres.password"
(umask 077; set -C; openssl rand -hex 32 > "$PG_PASSWORD_FILE") && chmod 0444 "$PG_PASSWORD_FILE"
```

| Step                | Command                                                                                                                                      | Expected result                                                   |
| ------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| Start both services | `docker compose up -d --wait`                                                                                                                | PostgreSQL passes its health check and the CLI stays up.          |
| Save the connection | `docker compose exec -T cli psgmui connection add demo --host postgres --user postgres --tls disable --password-stdin < "$PG_PASSWORD_FILE"` | The CLI connects to PostgreSQL before saving the profile.         |
| Inspect the roles   | `docker compose exec -T cli psgmui -p demo role list`                                                                                        | The JSON output includes the PostgreSQL login and built-in roles. |
| Open the interface  | `docker compose exec cli psgmui`                                                                                                             | Browse roles and users with the arrow keys.                       |
| Stop both services  | `docker compose down`                                                                                                                        | The database and vault remain in their respective named volumes.  |

This example uses the image's default non-TLS listener. For servers configured for TLS, keep the CLI default `verify-full` and use the hostname on the server certificate.
