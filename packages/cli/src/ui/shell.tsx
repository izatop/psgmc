import {Box, Text, useInput, useWindowSize} from "ink";
import {createContext, type ReactNode, useContext, useEffect, useRef, useState} from "react";

import type {Context} from "../io.mjs";
import {clean, color, fit, type Tab} from "./theme.mjs";

/**
 * Describe the state and navigation that every screen shares.
 * @category ui
 */
export type Shell = {
    context: Context;
    setContext(context: Context): void;
    go(tab: Tab): void;
    /** Replace the current tab with a form, confirmation or result until it closes. */
    open(view: ReactNode): void;
    close(message?: string): void;
    /** Remember the selected row of each list while a form covers it. */
    selection: Map<string, string>;
    /** Handle tab switching, context switching and quitting for a view that did not use the key. */
    globalKey(input: string): void;
};

/**
 * Provide the shared shell to screens.
 * @category ui
 */
export const ShellContext = createContext<Shell | undefined>(undefined);

/**
 * Read the shell of the running interface.
 * @category ui
 */
export function useShell() {
    const shell = useContext(ShellContext);
    if (!shell) throw new Error("The view is outside the psgmui shell");
    return shell;
}

/**
 * Turn a caught value into one printable message.
 * @category ui
 */
export function errorText(error: unknown) {
    return clean(error instanceof Error ? error.message : String(error));
}

/**
 * Load data for a view and ignore results that a newer request has replaced.
 * @category ui
 */
export function useLoad<T>(load: () => Promise<T>, key: string, delay = 0) {
    const [state, setState] = useState<{key?: string; data?: T; error?: string}>({});
    useEffect(() => {
        let current = true;
        const timer = setTimeout(async () => {
            try {
                const data = await load();
                if (current) setState({key, data});
            } catch (error) {
                if (current) setState({key, error: errorText(error)});
            }
        }, delay);

        return () => {
            current = false;
            clearTimeout(timer);
        };
    }, [key]);

    return state.key === key ? {...state, loading: false} : {loading: true, data: undefined, error: undefined};
}

/**
 * Report the space for panels and whether two of them fit side by side.
 * @category ui
 */
export function useLayout() {
    const {columns, rows} = useWindowSize();
    const height = Math.max(8, rows - 6);
    const wide = columns >= 100;
    return {columns, height, wide, listHeight: wide ? height : Math.ceil(height / 2)};
}

/**
 * Frame a group of related content under a title.
 * @category ui
 */
export function Panel(props: {
    title: string;
    children: ReactNode;
    focused?: boolean;
    tone?: string;
    width?: number;
    height?: number;
    grow?: boolean;
}) {
    const border = props.tone ?? (props.focused ? color.focus : color.line);
    return (
        <Box
            borderColor={border}
            borderStyle="round"
            flexDirection="column"
            flexGrow={props.grow ? 1 : 0}
            flexShrink={props.width || props.height ? 0 : 1}
            height={props.height}
            overflow="hidden"
            paddingX={1}
            width={props.width}>
            <Box flexShrink={0} marginBottom={1}>
                <Text bold color={props.tone ?? (props.focused ? color.focus : color.dim)} wrap="truncate">
                    {clean(props.title)}
                </Text>
            </Box>
            <Box flexDirection="column" flexShrink={0}>
                {props.children}
            </Box>
        </Box>
    );
}

/**
 * Show the keys that work in the current view.
 * @category ui
 */
export function Keys({items}: {items: [key: string, label: string][]}) {
    return (
        <Box flexShrink={0} height={1} overflow="hidden" paddingLeft={1}>
            <Text wrap="truncate">
                {items.map(([key, label], i) => (
                    <Text key={key} color={color.dim}>
                        {i ? "  " : ""}
                        <Text bold color={color.text}>
                            {key}
                        </Text>
                        {" " + label}
                    </Text>
                ))}
            </Text>
        </Box>
    );
}

/**
 * Show labelled values in two aligned columns.
 * @category ui
 */
export function Facts({items, label = 18}: {items: [string, string | undefined | null][]; label?: number}) {
    return (
        <Box flexDirection="column" flexShrink={0}>
            {items.map(([name, value]) => (
                <Text key={name} wrap="truncate">
                    <Text color={color.dim}>{fit(name, label)}</Text>
                    <Text color={color.text}>{clean(value || "none")}</Text>
                </Text>
            ))}
        </Box>
    );
}

/**
 * Describe one column of a selectable list.
 * @category ui
 */
export type Column<T> = {title: string; width: number; value(item: T): string; dim?: boolean; right?: boolean};

/**
 * Choose one row with the arrow keys, optionally after filtering by name.
 * @category ui
 */
export function List<T>(props: {
    id: string;
    items: T[];
    name(item: T): string;
    columns: Column<T>[];
    height: number;
    empty: string;
    onChange?(item: NoInfer<T> | undefined): void;
    onKey(input: string, item: T | undefined): void;
}) {
    const {globalKey, selection} = useShell();
    const state = useRef({
        cursor: Math.max(
            0,
            props.items.findIndex((item) => props.name(item) === selection.get(props.id)),
        ),
        filter: "",
        typing: false,
    });
    const [, redraw] = useState(0);
    const {current} = state;
    const visible = () =>
        props.items.filter((item) => props.name(item).toLowerCase().includes(current.filter.toLowerCase()));
    const shown = visible();
    const index = Math.min(current.cursor, Math.max(0, shown.length - 1));
    const selected = shown[index];
    const selectedName = selected && props.name(selected);
    useEffect(() => {
        if (selectedName !== undefined) selection.set(props.id, selectedName);
        props.onChange?.(selected);
    }, [selectedName, props.items]);

    useInput((input, key) => {
        const rows = visible();
        const last = Math.max(0, rows.length - 1);
        const at = Math.min(current.cursor, last);
        const enter = () => {
            if (current.typing) current.typing = false;
            else props.onKey("enter", rows[at]);
        };
        if (key.ctrl) globalKey("ctrl+" + input);
        else if (key.upArrow) current.cursor = Math.max(0, at - 1);
        else if (key.downArrow) current.cursor = Math.min(last, at + 1);
        else if (key.pageUp) current.cursor = Math.max(0, at - props.height);
        else if (key.pageDown) current.cursor = Math.min(last, at + props.height);
        else if (key.home) current.cursor = 0;
        else if (key.end) current.cursor = last;
        else if (key.escape) {
            const filtering = current.typing || current.filter;
            Object.assign(current, {filter: "", typing: false});
            if (!filtering) props.onKey("escape", rows[at]);
        } else if (key.return) enter();
        else if (key.backspace || key.delete) {
            if (current.typing) current.filter = Array.from(current.filter).slice(0, -1).join("");
            else if (key.delete) props.onKey("x", rows[at]);
        } else if (current.typing || input.startsWith("/")) {
            // A slow connection can deliver a filter and Enter in one chunk.
            const [text, ...rest] = (current.typing ? input : input.slice(1)).split("\r");
            current.typing = !rest.length;
            current.filter += text!.replace(/\p{Cc}/gu, "");
            current.cursor = 0;
        } else if (input) props.onKey(input, rows[at]);
        redraw((n) => n + 1);
    });

    const room = Math.max(1, props.height - (current.typing || current.filter ? 2 : 1));
    const start = Math.max(0, Math.min(index - Math.floor(room / 2), shown.length - room));
    return (
        <Box flexDirection="column">
            <Text color={color.dim} wrap="truncate">
                {"  " + props.columns.map((c) => fit(c.title, c.width, c.right)).join("  ")}
            </Text>
            {shown.slice(start, start + room).map((item, i) => {
                const active = start + i === index;
                return (
                    <Text
                        key={props.name(item)}
                        backgroundColor={active ? color.selected : undefined}
                        bold={active}
                        wrap="truncate">
                        <Text color={color.focus}>{active ? "❯ " : "  "}</Text>
                        {props.columns.map((c, n) => (
                            <Text key={c.title} color={c.dim && !active ? color.dim : color.text}>
                                {fit(c.value(item), c.width, c.right) + (n < props.columns.length - 1 ? "  " : "")}
                            </Text>
                        ))}
                    </Text>
                );
            })}
            {!shown.length && (
                <Text color={color.dim}>{current.filter ? "  Nothing matches" : "  " + props.empty}</Text>
            )}
            {(current.typing || current.filter) && (
                <Text color={color.warn}>
                    {"  Filter: " + current.filter}
                    {current.typing && <Text inverse> </Text>}
                </Text>
            )}
        </Box>
    );
}

/**
 * Lay out a section as a list with details beside it, or below it in a narrow terminal.
 * @category ui
 */
export function Page(props: {list: ReactNode; detail?: ReactNode; keys: [string, string][]}) {
    const {height, wide} = useLayout();
    return (
        <>
            <Box flexDirection={wide ? "row" : "column"} height={height}>
                {props.list}
                {props.detail}
            </Box>
            <Keys items={props.keys} />
        </>
    );
}

/**
 * Keep navigation working in a tab that has nothing to list.
 * @category ui
 */
export function Message({title, text, tone, onRetry}: {title: string; text: string; tone?: string; onRetry?(): void}) {
    const {globalKey} = useShell();
    const {height} = useLayout();
    useInput((input, key) => {
        if (input === "r" && onRetry) onRetry();
        else globalKey(key.ctrl ? "ctrl+" + input : input);
    });

    return (
        <>
            <Panel height={height} title={title} tone={tone}>
                <Text color={tone ?? color.dim}>{text}</Text>
            </Panel>
            <Keys
                items={[
                    ...(onRetry ? [["r", "retry"] as [string, string]] : []),
                    ["1-5", "sections"],
                    ["Ctrl+K", "switch context"],
                    ["q", "quit"],
                ]}
            />
        </>
    );
}
