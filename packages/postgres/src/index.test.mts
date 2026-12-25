import {expect, test} from "bun:test";

import {identifier} from "./index.mjs";

test("quote PostgreSQL names and reject truncation and NUL", () => {
    expect(identifier('a"b')).toBe('"a""b"');
    expect(identifier("x".repeat(63))).toHaveLength(65);
    for (const value of ["", "a\0b", "é".repeat(32)]) {
        expect(() => identifier(value)).toThrow();
    }
});
