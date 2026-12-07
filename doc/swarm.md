# Deploy with Docker Swarm

Run the following steps from a checkout with initialized submodules on a Swarm manager using [compose.stack.yml](examples/swarm/compose.stack.yml). The stack runs one CLI task on the node holding the SQLite volume. Choose a node that can reach the external PostgreSQL instance.

| Step                      | Action                                                                                                                                                                                                                                                                               |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Initialize a new vault    | From the checkout, run `sudo install -d -m 0700 /etc/psgmc`, then `sudo env PSGMC_ARTIFACTS_DIR=/etc/psgmc docker compose run --rm --build migrations`. The migration creates the missing 32-byte key at `/etc/psgmc/.secrets/master.key`. Back it up separately.                    |
| Restore an existing vault | Restore the original key on the manager and the matching SQLite volume on the task node. The CLI runs as UID 1000 and needs write access to the volume.                                                                                                                              |
| Select the image and node | [Choose a release](images.md). Export `PSGMC_IMAGE` with the full image reference and `PSGMC_NODE` with the Swarm hostname holding the volume. Export `PSGMC_KEY_FILE` if the key is outside the default path. The account running the deploy command needs read access to the file. |
| Deploy or update          | Run `docker stack deploy -c doc/examples/swarm/compose.stack.yml psgmc`. For a private image, add `--with-registry-auth` before the stack name. Reuse the same stack name, volume and key for updates.                                                                               |
| Verify                    | Run `docker service ps psgmc_cli` to locate the running task and `docker service inspect psgmc_cli --format '{{json .Spec.TaskTemplate.ContainerSpec.Secrets}}'` to check its secret mount.                                                                                          |

On first deployment, Docker creates a stack-scoped secret from the key file and mounts it at `/run/secrets/psgmc-key`. It encrypts the connection profiles stored under `/data`. Enter PostgreSQL credentials when adding a connection. An automated deployment can restore the key file from a secret manager before running the deploy command.

To use an existing Swarm secret, replace `file:` under the top-level `secrets.psgmc-key` with `external: true` and `name: existing-swarm-secret-name`. Keep the service target `psgmc-key`. [Docker secrets reference](https://docs.docker.com/reference/compose-file/secrets/)

### Operating the deployed CLI

The image installs `cli` in `/usr/local/bin`. The `nodemon` process keeps the task available between sessions and exits on SIGTERM or SIGINT.

| Task                       | Command                                                            | Where to run it                                                               |
| -------------------------- | ------------------------------------------------------------------ | ----------------------------------------------------------------------------- |
| Locate the task            | `docker service ps <service>`                                      | Swarm manager.                                                                |
| Find the running container | `docker ps --filter label=com.docker.swarm.service.name=<service>` | Node running the task.                                                        |
| Open a session             | `docker exec -it <container-id> cli`                               | Task node. Use the current container ID after a service update or reschedule. |
