# Deploy with Docker Swarm

The stack expects an external Swarm secret named `psgmc-key`. Swarm mounts it read-only at `/run/secrets/psgmc-key` for the CLI (UID 1000). The `profiles` volume holds the encrypted SQLite database. Use one replica and constrain it to the node holding that volume. [Docker Swarm secrets](https://docs.docker.com/engine/swarm/secrets/)

## Provision the secret once

For a new, disposable vault, a Swarm manager can generate the key directly into Docker. Run this once using Bash:

```sh
set -o pipefail
openssl rand 32 | docker secret create psgmc-key -
```

This creates no host file. To recover a production vault on another cluster, retain a protected copy of its original key using the provisioning procedure below.

For a **new vault**, generate 32 random bytes once with your secret manager and retain the original for recovery. For an **existing vault**, use its original key. An automation runner with access to the Swarm manager can import it through stdin. In this example, the secret manager exposes the raw bytes to the provisioning job as a temporary file. Keep the backup separate from the database volume.

```sh
set -eu
name=${PSGMC_SECRET_NAME:-psgmc-key}
if ! docker secret inspect "$name" >/dev/null 2>&1; then
    test "$(wc -c < "$VAULT_KEY_INPUT")" -eq 32
    docker secret create "$name" - < "$VAULT_KEY_INPUT"
fi
```

Use one provisioning job per vault. Subsequent deployments need only the Swarm secret name. If multiple stacks share a cluster, assign each vault its own secret name. When upgrading an installation that sourced the key from `/etc/psgmc/.secrets/master.key`, import that same key into the external secret before deploying against the existing volume.

## Deploy from CI

Point the runner's Docker context at a Swarm manager. Supply the [stack manifest](examples/swarm/compose.stack.yml) as a deployment artifact. Set `STACK_MANIFEST` to its path; the task node needs neither the manifest nor a checkout.

| Input               | Value                                                                |
| ------------------- | -------------------------------------------------------------------- |
| `PSGMC_IMAGE`       | Published image reference, preferably a [release digest](images.md). |
| `PSGMC_NODE`        | Swarm hostname of the node holding the vault volume.                 |
| `PSGMC_SECRET_NAME` | External secret name. Defaults to `psgmc-key`.                       |

```sh
docker stack deploy --detach=false -c "$STACK_MANIFEST" psgmc
docker service ps psgmc_cli
docker service inspect psgmc_cli --format '{{json .Spec.TaskTemplate.ContainerSpec.Secrets}}'
```

Keep the same stack name and volume on updates. For a private registry add `--with-registry-auth` to the deploy command.

## Operating the deployed CLI

The image installs `cli` in `/usr/local/bin`. The `nodemon` process keeps the task available between sessions and exits on SIGTERM or SIGINT.

| Task                       | Command                                                            | Where to run it                                                               |
| -------------------------- | ------------------------------------------------------------------ | ----------------------------------------------------------------------------- |
| Locate the task            | `docker service ps <service>`                                      | Swarm manager.                                                                |
| Find the running container | `docker ps --filter label=com.docker.swarm.service.name=<service>` | Node running the task.                                                        |
| Open a session             | `docker exec -it <container-id> cli`                               | Task node. Use the current container ID after a service update or reschedule. |
