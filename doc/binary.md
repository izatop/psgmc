# Install the Linux CLI

## Install from GitHub Releases

With Bun on your `PATH`, you can run psgmui as a console utility. Each release from 0.3.0 includes a file named `psgmui` with the application and its JavaScript dependencies. Its shebang selects the installed Bun runtime. CI tests this bundle with Bun 1.4.5.

```sh
bun --version
curl -fL https://github.com/izatop/psgmc/releases/latest/download/psgmui -o ./psgmui &&
    sudo install -m 0755 ./psgmui /usr/local/bin/psgmui
psgmui --help
```

Then [open a vault](#open-a-vault-on-the-server) and run `psgmui connection add`. Run `psgmui` to open the interface or pass command arguments directly.

## Build a binary with the Bun runtime included

Build on a Linux machine matching the server's architecture and libc. Use the Bun version pinned in the [Dockerfile](../Dockerfile). The compiled executable includes the Bun runtime. Only the build host needs Bun and the TypeSec checkout.

| Step                             | Command                                                                                                                     |
| -------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| Fetch submodules                 | `git submodule update --init --recursive`                                                                                   |
| Install workspace dependencies   | `bun install --frozen-lockfile`                                                                                             |
| Compile from the repository root | `bun build --compile --production --define process.env.DEV=false packages/cli/src/main.mts --outfile .artifacts/bin/psgmui` |
| Check the artifact               | `.artifacts/bin/psgmui --help`                                                                                              |
| Copy to the server               | `scp .artifacts/bin/psgmui operator@server:psgmui`                                                                          |
| Install on the server            | `sudo install -m 0755 ./psgmui /usr/local/bin/psgmui`                                                                       |

## Open a vault on the server

Run the CLI under a dedicated operator account. Set `PSGMC_STORE` to a writable SQLite path in that account's environment. The executable always reads its 32-byte key from `/run/secrets/psgmc-key`. On Linux, `/run` is typically temporary. Arrange for your secret manager to provision the original key there at boot before the CLI runs.

For a manual session, [prepare a persistent key](standalone.md#prepare-the-vault-key) as the operator or restore the matching key for an existing vault. Use that same account for the following commands.

```sh
install -d -m 0700 "$HOME/.local/share/psgmc"
export PSGMC_STORE="$HOME/.local/share/psgmc/profiles.sqlite"
sudo mkdir -p /run/secrets
sudo install -o "$(id -un)" -m 0400 "$PSGMC_KEY_FILE" /run/secrets/psgmc-key
psgmui connection list
```

On a fresh vault the list is empty. Run `psgmui connection add` to save a connection, then `psgmui` to open the interface.
