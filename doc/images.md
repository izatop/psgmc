# Container image

The [CI workflow](../.github/workflows/ci.yml) checks types, lint, formatting, unit tests and Compose/Stack configuration. It runs Docker integration tests on PostgreSQL 18 and 17, builds the Linux amd64 CLI image and verifies that commands work through `docker exec`.

After installing dependencies from the lockfile, CI runs `bun audit` on runtime and development dependencies. If the audit fails, the image build and publication are blocked. Run the same command from the repository root to see the advisories.

| Task             | Action                                                                                                                                                                                                                                                                                                                         |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Publish          | Push to `main` or run **CI and container image** manually on `main`. After verification, the workflow publishes to `ghcr.io/izatop/psgmc` using `GITHUB_TOKEN` with `packages: write`. Pull requests run verification only.                                                                                                    |
| Select a release | Use the digest from the publish job summary to pin the image. Tags `sha-<full-commit-sha>` and `main` are also available.                                                                                                                                                                                                      |
| Pull the image   | Public GHCR packages support anonymous pulls. For a private package, run `docker login ghcr.io` with a GitHub username and a classic PAT with `read:packages` and package access. [GitHub Container Registry](https://docs.github.com/en/packages/working-with-a-github-packages-registry/working-with-the-container-registry) |

For a local image built from the checkout, run `git submodule update --init --recursive`, then `docker build -t psgmc:local .`. Set `PSGMC_IMAGE=psgmc:local` in the shell that runs the Compose examples. The published image targets Linux amd64.
