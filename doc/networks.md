# Attach a standalone CLI to database networks

Use one standalone vault to manage PostgreSQL services in separate Compose projects on the same Docker host. Apply a network override for each database the CLI needs to reach. These files are Compose overrides selected with `-f`.

## Give each database a distinct DNS name

In the Compose project that owns the billing database, add the network and alias to its existing PostgreSQL service. Preserve its other networks. Repeat for inventory using `inventory-data` and `inventory-postgres`. Apply each database project's configuration so the networks exist before starting psgmc.

```yaml
services:
    postgres:
        networks:
            default: {}
            billing:
                aliases: [billing-postgres]
networks:
    billing:
        name: billing-data
```

The alias belongs to the database service. This lets the CLI address both instances even when their Compose service names are both `postgres`. For existing networks with other names, set `BILLING_NETWORK` and `INVENTORY_NETWORK` to their Docker network names.

## Start the CLI on both networks

Copy the [standalone manifest](examples/standalone/compose.yml), [billing override](examples/networks/network-profile-billing.yml), and [inventory override](examples/networks/network-profile-inventory.yml) into one deployment directory. [Prepare the key](standalone.md#prepare-the-vault-key), then run the commands there. For one network, omit the other override.

```sh
export COMPOSE_FILE=compose.yml:network-profile-billing.yml:network-profile-inventory.yml
docker compose up -d cli
```

| Task                         | Command or prompt value                                                                                                  |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| Add the billing connection   | Run `docker compose exec cli psgmui connection add`. Choose profile `billing`, host `billing-postgres`, and port `5432`. |
| Add the inventory connection | Repeat with profile `inventory` and host `inventory-postgres`. Select the TLS mode supported by each server.             |
| Verify each route            | Run `docker compose exec -T cli psgmui -p billing role list`, then repeat with `-p inventory`.                           |

When using `verify-full`, the connection hostname must match the database certificate.
