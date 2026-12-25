# Install the Linux CLI

Releases after 0.3.0 include a standalone executable for Linux on x86-64 and ARM64. [GitHub Actions](../.github/workflows/ci.yml) builds and tests it on each architecture. It contains the Bun runtime and needs glibc, as in Debian, Ubuntu, Fedora or RHEL. On Alpine Linux, use the [container image](images.md).

## Install the standalone executable

```sh
case "$(uname -m)" in
    x86_64) arch=x64 ;;
    aarch64) arch=arm64 ;;
esac
base=https://github.com/izatop/psgmc/releases/latest/download
curl -fLO "$base/psgmc-linux-$arch.tar.gz" -fLO "$base/SHA256SUMS" &&
    sha256sum --check --ignore-missing SHA256SUMS &&
    tar -xzf "psgmc-linux-$arch.tar.gz" &&
    sudo install -m 0755 psgmc /usr/local/bin/psgmc
psgmc --help
```

Then [open a vault](#open-a-vault-on-the-server) and run `psgmc connection add`. Run `psgmc` to open the interface or pass command arguments directly.

## Install the script for Bun

If [Bun](https://bun.sh) is on your `PATH`, you can download the much smaller `psgmc` file instead. It contains the application and its JavaScript dependencies, and its shebang selects the installed Bun runtime. CI tests this file with Bun 1.4.5.

```sh
curl -fL https://github.com/izatop/psgmc/releases/latest/download/psgmc -o ./psgmc &&
    sudo install -m 0755 ./psgmc /usr/local/bin/psgmc
```

## Open a vault on the server

Run the CLI under a dedicated operator account. Set `PSGMC_STORE` to a writable SQLite path in that account's environment. The executable always reads its 32-byte key from `/run/secrets/psgmc-key`. On Linux, `/run` is typically temporary. Arrange for your secret manager to provision the original key there at boot before the CLI runs.

For a manual session, [prepare a persistent key](standalone.md#prepare-the-vault-key) as the operator or restore the matching key for an existing vault. Use that same account for the following commands.

```sh
install -d -m 0700 "$HOME/.local/share/psgmc"
export PSGMC_STORE="$HOME/.local/share/psgmc/profiles.sqlite"
sudo mkdir -p /run/secrets
sudo install -o "$(id -un)" -m 0400 "$PSGMC_KEY_FILE" /run/secrets/psgmc-key
psgmc connection list
```

On a fresh vault the list is empty. Run `psgmc connection add` to save a connection, then `psgmc` to open the interface.
