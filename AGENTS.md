# Developing psgmc

This Bun monorepo follows the engineering and style conventions of its vendored TypeSec checkout. PostgreSQL 18 is the primary target. Exercise the same features on PostgreSQL 17.

## Before editing

- Read the relevant implementation, callers and tests. State material assumptions, expose meaningful tradeoffs and clarify ambiguity that changes the outcome.
- Define an observable success criterion for each change. For multi-step work, pair each step with a verification command or observed result.
- Search TypeSec's API before writing a helper, type or pipeline or adding a utility dependency. Use the package and import path reported by the index. Inspect its source when the signature alone does not settle behavior.

    ```sh
    bun run typesec:api packages
    bun run typesec:api search pipeline --package @typesec/pipe
    bun run typesec:api show pipeline
    bun vendor/typesec/packages/bootstrap/bin/typesec api search --undocumented
    ```

- Read existing working notes in the ignored `.agents/doc/` directory when continuing a task. Keep local decisions, dated evidence, open questions and verification results there, one directory per task. Check notes against the worktree. Record implementation, verification, user acceptance and commits separately.

## Scope and structure

- Make the smallest change that delivers the requested behavior. Reuse existing operations. Preserve surrounding style and unrelated work. Remove imports and code made obsolete by your change.
- Use Bun directly for source execution, workspaces, dependency management, testing, formatting, SQLite and PostgreSQL. Application and test sources use `.mts`. Relative imports use `.mjs` specifiers. Ink components in `packages/cli/src/ui` use `.tsx` and `.jsx` specifiers. New commands belong to their domain. The terminal interface, prompts and flag-based CLI share the operations in `packages/postgres`.
- Keep package boundaries explicit with workspace dependencies, package exports and project references in `packages/tsconfig.json`. Public signature types must be importable. Give indexed functions, classes, methods and types a one-sentence JSDoc and an `@category`. Preserve published API contracts through changes.
- Validate external input with Zod at the boundary. Use TypeSec pipelines for typed processing stages. Import utilities through their documented subpaths. Use `@typesec/the/assert` when a TypeSec assertion is needed.
- Make owned resources disposable and scope their lifetimes with `using` or `await using`. Prefix a binding used only for disposal with an underscore. Keep private class state in `#fields`. Never print profile credentials or encryption keys.
- Start each entry point through `main` from `@typesec/runtime`. Reach the shared controller through `runtime()` and the active task through `use()`. Stop long work on `runtime().signal`. Keep runtime log messages out of stdout, which carries the JSON results. Read the mode with `getNodeEnv()`. Keep HMR development-only. The production Docker image runs the standalone CLI built with `bun build --compile --aot`.
- Keep code, documentation, test names and identifiers in English. Conversation and local working notes can use the user's language.

## Code layout

- Use `bun fmt` on changed files during development. Let it order imports. The project uses `.editorconfig` for indentation, line width and line endings, and `bunfig.toml` for formatter options.
- Separate logical blocks with blank lines. Keep related consecutive one-line statements together. After an expanded multiline call or literal, leave a blank line before the next statement. Start a new logical block before a comment except at the start of a block or after another comment.
- Keep adjacent closing delimiters together. Keep `else`, `catch` and `finally` attached to the preceding block. Review these boundaries manually, since the formatter preserves intentional blank lines.
- Preserve TypeSec-synchronized files and script definitions. Keep project-specific settings and tooling in their own files. Scope tests, lint and formatting to project sources and leave `vendor/` to its own repository.
- Keep the Docker build context deny-by-default. Use the existing package source layout to include application files. Mount secret files through Docker secrets. Host-side local secret sources belong under the ignored `.artifacts/.secrets/`.
- Bun workspaces use the global package store. Keep the shared cache intact and use a targeted install or update to repair a dependency.

## Verification

- Put the primary unit tests of a module beside its source: `io.test.mts` tests `io.mts`. Put integration tests in `test/<ModuleName>/<CaseName>.integration.test.mts` and additional unit suites in `test/<ModuleName>/<CaseName>.unit.test.mts`, relative to the source directory. Import the tested module through its `.mjs` specifier. Separate arrange, act and assert blocks.
- Cover observable behavior, guard success and failure, cleanup and effects on existing callers. Type-test generic inference and narrowing where relevant. Use `isXEqualToY` and `isXExtendsOfY` from `@typesec/the/test` for those assertions.
- Unit tests run without services. Real PostgreSQL cases are integration tests. Keep tests sequential by default. Isolate fixtures, sockets, files and database state when using concurrency.
- Use `bun run check:tsc:watch` for incremental feedback. Before reporting completion, run `bun run check`, `bun test`, `bin/test-in-docker .integration.test.`, `bun run lint` and `bun fmt --check`. Re-run affected checks after formatting or editing. Verify the relevant command through its actual entrypoint.

<!-- typesec:start -->

## TypeSec development standard

Read and follow the [TypeSec rules](vendor/typesec/.agents/rules.md) before making changes.
TypeSec rules take precedence over conflicting project conventions. Report conflicts and use the relevant TypeSec skills.

<!-- typesec:end -->
