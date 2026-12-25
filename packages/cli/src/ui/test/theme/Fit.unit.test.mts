import {expect, test} from "bun:test";

import {fit} from "../../theme.mjs";

test("fit names to terminal cells without passing control sequences through", () => {
    const wide = fit("数据库", 5);
    const escape = fit("a\u001b[2Jb", 8);

    expect(fit("billing", 9)).toBe("billing  ");
    expect(fit("9", 3, true)).toBe("  9");
    expect(fit("billing_migrator", 8)).toBe("billing…");
    expect(Bun.stringWidth(wide)).toBe(5);
    expect(escape).toBe("a·[2Jb  ");
});
