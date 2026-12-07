# Connect a standalone container to existing databases

Copy [compose.yml](examples/standalone/compose.yml) into a deployment directory and run the commands there. The service uses the [CLI image](images.md) and a named volume for saved connections. The database hostname must resolve from inside the container.

## Prepare the vault key

Use an absolute path outside the checkout. For an existing vault, restore the original 32-byte key and set `PSGMC_KEY_FILE` to its path. For a new vault, run the following as the operator. The shell refuses to overwrite an existing file. The private parent directory restricts host access, and the file mode lets UID 1000 read the mounted Compose secret.

```sh
install -d -m 0700 "$HOME/.config/psgmc"
export PSGMC_KEY_FILE="$HOME/.config/psgmc/master.key"
(umask 077; set -C; openssl rand 32 > "$PSGMC_KEY_FILE") && chmod 0444 "$PSGMC_KEY_FILE"
```

Keep the path in your deployment environment for subsequent Compose commands. Back up the [vault and key](vault.md) together as a recovery set.

## Start the CLI

| Task                                       | Command                                                  |
| ------------------------------------------ | -------------------------------------------------------- |
| Start the service                          | `docker compose up -d cli`                               |
| Save a connection through the prompts      | `docker compose exec cli cli connection add`             |
| List profiles to verify the saved name     | `docker compose exec -T cli cli connection list`         |
| Open the menu                              | `docker compose exec cli cli`                            |
| List roles for a profile named production  | `docker compose exec -T cli cli -p production role list` |
| Stop the service and keep the named volume | `docker compose down`                                    |

For scripted operations, the first `cli` selects the Compose service and the second invokes the executable. See the [command reference](commands.md).
