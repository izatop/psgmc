import {expect, test} from "bun:test";

test("require a terminal for guided input and keep help available to scripts", () => {
    const entry = "packages/cli/src/main.mts";
    const menu = Bun.spawnSync(["bun", entry], {stdin: "ignore"});
    const help = Bun.spawnSync(["bun", entry, "user", "add", "--help"], {stdin: "ignore"});

    expect(menu.exitCode).toBe(1);
    expect(menu.stderr.toString()).toContain("requires a terminal");
    expect(help.exitCode).toBe(0);
    expect(help.stdout.toString()).toContain("--password-stdin");
});
