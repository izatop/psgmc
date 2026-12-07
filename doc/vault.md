# Credentials, backup and recovery

| Item                 | Operating rule                                                                                                                                                                                                                                                 |
| -------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| PostgreSQL passwords | Enter the external login password at the hidden prompt for `connection add` or `replace`. Use `user add` or `user change --password` for a managed user's password. After rotating a saved login's credentials, refresh its profile with `connection replace`. |
| Automation           | Pass UTF-8 input with `--password-stdin`. The CLI removes one trailing line ending. On the task node, use `docker exec -i` to forward stdin.                                                                                                                   |
| Vault                | The `profiles` volume contains `/data/profiles.sqlite`. Profile names and settings, including passwords, are encrypted together with AES-256-GCM. A keyed digest supports lookup by name.                                                                      |
| Key                  | Swarm mounts the external secret named by `PSGMC_SECRET_NAME` (default `psgmc-key`) at `/run/secrets/psgmc-key`. See [provisioning the secret](swarm.md#provision-the-secret-once).                                                                            |
| Backup and restore   | Stop vault writers before copying the volume. Back up the volume and its original master key separately. Restore both and ensure UID 1000 can write the vault and read the mounted key. Keep the volume when removing containers.                              |

If your credential provider supplies `DB_PASSWORD`, run this on the task node with `CONTAINER_ID` set to the running task container ID.

```sh
printf '%s' "$DB_PASSWORD" | docker exec -i "$CONTAINER_ID" cli connection replace production --host db.example.org --user dbadmin --password-stdin
```
