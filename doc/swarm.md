# Deploy with Docker Swarm

On a Swarm manager, save [compose.stack.yml](examples/swarm/compose.stack.yml) in your deployment directory. You need Docker, OpenSSL, and the published CLI image. Choose a task node that can reach PostgreSQL and holds the vault volume.

## Create the vault key on the host

For a **new vault**, open a root shell on the manager (`sudo -i`). Generate the key at the stack's default host path. The CLI requires exactly 32 raw bytes. The shell protects an existing key from being overwritten.

```sh
install -d -m 0700 /etc/psgmc/.secrets
export PSGMC_KEY_FILE=/etc/psgmc/.secrets/master.key
(umask 077; set -C; openssl rand 32 > "$PSGMC_KEY_FILE")
test "$(wc -c < "$PSGMC_KEY_FILE")" -eq 32
```

Back up the key separately from the SQLite volume. For an **existing vault**, restore its original key at this path. If you previously generated the key under `$HOME/.config/psgmc`, keep using that same key. Set `PSGMC_KEY_FILE` to its absolute path to override the default. Run the deploy commands in the same root shell from the directory containing the manifest.

## Deploy the stack

| Step                      | Action                                                                                                                                                   |
| ------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Select the image and node | Export `PSGMC_IMAGE=ghcr.io/izatop/psgmc:v0.1.1` or [another release](images.md). Set `PSGMC_NODE` to the Swarm hostname holding the volume.             |
| Deploy or update          | Run `docker stack deploy -c compose.stack.yml psgmc` in the deployment directory. For a private image, add `--with-registry-auth` before the stack name. |
| Verify                    | Run `docker service ps psgmc_cli` to locate the running task and `docker secret inspect psgmc_psgmc-key` to inspect the secret metadata.                 |

With the supplied manifest, Docker creates the stack-scoped secret from the file and mounts it at `/run/secrets/psgmc-key` for UID 1000. Reuse the same stack name, volume, and key on updates.

## Use a pre-created Swarm secret

If you manage secrets separately, create the secret once on a manager from the same backed-up key file:

```sh
docker secret create psgmc-key "$PSGMC_KEY_FILE"
```

Replace only the top-level `secrets` section of the manifest with the following. Keep the service's secret mount as supplied.

```yaml
secrets:
    psgmc-key:
        external: true
```

The stack then uses the existing `psgmc-key` secret on each deployment. [Docker secrets reference](https://docs.docker.com/reference/compose-file/secrets/)

## Operating the deployed CLI

The image installs `cli` in `/usr/local/bin`. The `nodemon` process keeps the task available between sessions and exits on SIGTERM or SIGINT.

| Task                       | Command                                                            | Where to run it                                                               |
| -------------------------- | ------------------------------------------------------------------ | ----------------------------------------------------------------------------- |
| Locate the task            | `docker service ps <service>`                                      | Swarm manager.                                                                |
| Find the running container | `docker ps --filter label=com.docker.swarm.service.name=<service>` | Node running the task.                                                        |
| Open a session             | `docker exec -it <container-id> cli`                               | Task node. Use the current container ID after a service update or reschedule. |
