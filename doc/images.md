# Container image

The [CI workflow](../.github/workflows/ci.yml) checks types, lint, formatting, unit tests and Compose/Stack configuration. It runs Docker integration tests on PostgreSQL 18 and 17, builds the Linux amd64 CLI image and verifies that commands work through `docker exec`.

After installing dependencies from the lockfile, CI runs `bun audit` on runtime and development dependencies. If the audit fails, the image build and publication are blocked. Run the same command from the repository root to see the advisories.

| Task             | Action                                                                                                                                                                                                                                                                                                                         |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Publish          | Push a stable version tag using `bin/release`. After verification, the publish job pushes the tested image to GHCR. Pull requests, pushes to `main`, and manual runs build and test the image without publishing it.                                                                                                           |
| Select a release | Use `docker pull ghcr.io/izatop/psgmc:latest` for the most recently published stable image. Pin a deployment with `PSGMC_IMAGE=ghcr.io/izatop/psgmc:vX.Y.Z`, the commit tag, or the digest from the publish job summary.                                                                                                       |
| Pull the image   | Public GHCR packages support anonymous pulls. For a private package, run `docker login ghcr.io` with a GitHub username and a classic PAT with `read:packages` and package access. [GitHub Container Registry](https://docs.github.com/en/packages/working-with-a-github-packages-registry/working-with-the-container-registry) |

For a local image built from the checkout, run `git submodule update --init --recursive`, then `docker build -t psgmc:local .`. Set `PSGMC_IMAGE=psgmc:local` in the shell that runs the Compose examples. The published image targets Linux amd64.
