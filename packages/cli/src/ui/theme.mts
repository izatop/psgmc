/**
 * List the sections of the terminal interface in tab order.
 * @category ui
 */
export const tabs = ["connection", "database", "user", "role", "template"] as const;

/**
 * Name one section of the terminal interface.
 * @category ui
 */
export type Tab = (typeof tabs)[number];

/**
 * Assign one meaning to each terminal color.
 * @category ui
 */
export const color = {
    text: "#D6DEE6",
    dim: "#8593A1",
    line: "#56636F",
    focus: "#74B3E6",
    selected: "#21405A",
    raised: "#26323D",
    ink: "#111820",
    ok: "#86C48D",
    warn: "#E6B85E",
    danger: "#EC8074",
};

/**
 * Replace control characters so that a stored name cannot drive the terminal.
 * @category ui
 */
export function clean(value: string) {
    return value.replace(/\p{Cc}/gu, "·");
}

/**
 * Pad or shorten text to an exact number of terminal cells.
 * @category ui
 */
export function fit(value: string, width: number, right = false) {
    let text = clean(value);
    if (Bun.stringWidth(text) > width) {
        const chars = Array.from(text);
        while (chars.length && Bun.stringWidth(chars.join("")) > width - 1) chars.pop();
        text = chars.join("") + "…";
    }

    const space = " ".repeat(Math.max(0, width - Bun.stringWidth(text)));
    return right ? space + text : text + space;
}
