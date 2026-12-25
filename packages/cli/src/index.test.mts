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

test("prompt for missing answers and stop with code 130 on Ctrl+C", async () => {
    const steps = [
        ["? name:", "\r"],
        ["A value is required", "production\r"],
        ["? host:", "db.example\r"],
        ["? port: 5432", "\r"],
        ["? user:", "x\u007fadmin\r"],
        ["? database-name: postgres", "\r"],
        ["❯ verify-full", "\u001b[B"],
        ["❯ disable", "\r"],
        ["PostgreSQL password:", "hidden"],
        ["••••••", "\u0003"],
    ] as const;
    let output = "";
    let pending = "";
    let step = 0;

    const session = Bun.spawn(["bun", "packages/cli/src/main.mts", "connection", "add"], {
        timeout: 4000,
        terminal: {
            cols: 100,
            rows: 30,
            data(terminal, bytes) {
                const chunk = Buffer.from(bytes).toString();
                output += chunk;
                pending += chunk;
                const next = steps[step];
                if (next && Bun.stripANSI(pending).includes(next[0])) {
                    step++;
                    pending = "";
                    terminal.write(next[1]);
                }
            },
        },
    });

    try {
        expect(await session.exited).toBe(130);
        expect(steps[step]).toBeUndefined();
        expect(output).toContain("admin");
        expect(output).not.toContain("hidden");
    } finally {
        session.terminal?.close();
    }
});
