import {Box, Text, useInput, usePaste} from "ink";
import {type ReactNode, useEffect, useRef, useState} from "react";

import {errorText, Keys, Panel, useLayout, useShell} from "./shell.jsx";
import {clean, color, fit} from "./theme.mjs";

/**
 * Hold form answers by field name.
 * @category ui
 */
export type Values = Record<string, string>;

/**
 * Describe a text, hidden or multiple-choice form field.
 * @category ui
 */
export type Field = {
    name: string;
    label: string;
    value?: string;
    secret?: boolean;
    placeholder?: string;
    choices?: {value: string; label: string}[];
    when?(values: Values): boolean;
};

/**
 * Describe a form button and the operation it runs.
 * @category ui
 */
export type Action = {label: string; run(values: Values): Promise<string | void>};

/**
 * Edit fields with the keyboard and run the chosen action, keeping the answers if it fails.
 * @category ui
 */
export function Form(props: {title: string; fields: Field[]; actions: Action[]; note?: ReactNode; tone?: string}) {
    const {close} = useShell();
    const {height} = useLayout();
    const state = useRef({
        values: Object.fromEntries(props.fields.map((f) => [f.name, f.value ?? f.choices?.[0]?.value ?? ""])),
        at: 0,
        caret: Array.from(props.fields[0]?.value ?? "").length,
        busy: false,
        mounted: true,
    });
    const {current} = state;
    const [status, setStatus] = useState<{text: string; tone: string}>();
    const [, redraw] = useState(0);
    useEffect(() => {
        current.mounted = true;
        return () => void (current.mounted = false);
    }, []);

    const fields = () => props.fields.filter((f) => !f.when || f.when(current.values));
    const move = (step: number) => {
        const total = fields().length + props.actions.length;
        current.at = (current.at + step + total) % total;
        const field = fields()[current.at];
        current.caret = field ? Array.from(current.values[field.name]!).length : 0;
    };
    const run = async (action: Action | undefined) => {
        if (!action || current.busy) return;
        current.busy = true;
        setStatus({text: action.label + "…", tone: color.dim});
        try {
            const message = await action.run({...current.values});
            if (current.mounted) setStatus(message ? {text: message, tone: color.ok} : undefined);
        } catch (error) {
            if (current.mounted) setStatus({text: errorText(error), tone: color.danger});
        } finally {
            current.busy = false;
        }
    };
    const insert = (raw: string) => {
        const field = fields()[current.at];
        const text = raw.replace(/\p{Cc}/gu, "");
        if (!field || field.choices || !text) return;
        const chars = Array.from(current.values[field.name]!);
        const added = Array.from(text);
        chars.splice(current.caret, 0, ...added);
        current.values[field.name] = chars.join("");
        current.caret += added.length;
    };
    const isChoice = () => !!fields()[current.at]?.choices;
    const shift = (step: number) => {
        const field = fields()[current.at];
        if (!field) return move(step);
        const value = current.values[field.name]!;
        if (field.choices) {
            const {choices} = field;
            const index = choices.findIndex((choice) => choice.value === value);
            current.values[field.name] = choices[(index + step + choices.length) % choices.length]!.value;
        } else current.caret = Math.max(0, Math.min(Array.from(value).length, current.caret + step));
    };
    const erase = () => {
        const field = fields()[current.at];
        if (!field || field.choices || !current.caret) return;
        const chars = Array.from(current.values[field.name]!);
        chars.splice(--current.caret, 1);
        current.values[field.name] = chars.join("");
    };
    const control = (input: string) => {
        const field = fields()[current.at];
        if (input === "s") void run(props.actions[0]);
        if (input === "u" && field && !field.choices) {
            current.values[field.name] = "";
            current.caret = 0;
        }
    };
    const enter = () => {
        const index = current.at - fields().length;
        if (index >= 0) void run(props.actions[index]);
        else move(1);
    };

    usePaste((text) => {
        if (!current.busy) insert(text);
        redraw((n) => n + 1);
    });

    useInput((input, key) => {
        if (current.busy) return;
        if (key.escape) return close();
        if (key.ctrl) control(input);
        else if (key.tab) move(key.shift ? -1 : 1);
        else if (key.downArrow) move(1);
        else if (key.upArrow) move(-1);
        else if (key.return) enter();
        else if (key.leftArrow) shift(-1);
        else if (key.rightArrow) shift(1);
        else if (key.backspace || key.delete) erase();
        else {
            // A slow connection can deliver several keystrokes in one chunk.
            for (const part of input.split(/(\p{Cc})/u)) {
                if (part === "\t") move(1);
                else if (part === "\r") enter();
                else if (part === "\u007f" || part === "\b") erase();
                else if (part === "\u0013") control("s");
                else if (part === "\u0015") control("u");
                else if (part === " " && isChoice()) shift(1);
                else if (part === " " && current.at >= fields().length) enter();
                else insert(part);
            }
        }
        redraw((n) => n + 1);
    });

    const shown = fields();
    return (
        <>
            <Panel focused height={height} title={props.title} tone={props.tone}>
                {shown.map((field, i) => {
                    const active = i === current.at;
                    return (
                        <Box key={field.name} flexShrink={0}>
                            <Text bold={active} color={active ? color.focus : color.dim}>
                                {(active ? "❯ " : "  ") + fit(field.label, 20)}
                            </Text>
                            {field.choices ? (
                                <Text wrap="truncate">
                                    {field.choices.map((c) => {
                                        const on = c.value === current.values[field.name];
                                        return (
                                            <Text key={c.value} bold={on} color={on ? color.text : color.dim}>
                                                {(on ? "(•) " : "( ) ") + clean(c.label) + "   "}
                                            </Text>
                                        );
                                    })}
                                </Text>
                            ) : (
                                <Input
                                    active={active}
                                    caret={current.caret}
                                    placeholder={field.placeholder}
                                    secret={field.secret}
                                    value={current.values[field.name]!}
                                />
                            )}
                        </Box>
                    );
                })}
                <Box flexShrink={0} gap={2} marginLeft={2} marginY={1}>
                    {props.actions.map((action, i) => {
                        const active = shown.length + i === current.at;
                        return (
                            <Text
                                key={action.label}
                                backgroundColor={active ? (props.tone ?? color.focus) : color.raised}
                                bold={active}
                                color={active ? color.ink : color.text}>
                                {`  ${clean(action.label)}  `}
                            </Text>
                        );
                    })}
                </Box>
                {status && (
                    <Box flexShrink={0} marginBottom={1} marginLeft={2}>
                        <Text color={status.tone}>{status.text}</Text>
                    </Box>
                )}
                {props.note && <Box marginLeft={2}>{props.note}</Box>}
            </Panel>
            <Keys
                items={[
                    ["↑↓", "field"],
                    ["←→", "choose"],
                    ["Enter", "next or run"],
                    ["Ctrl+S", props.actions[0]!.label],
                    ["Esc", "cancel"],
                ]}
            />
        </>
    );
}

function Input(props: {value: string; caret: number; active: boolean; secret?: boolean; placeholder?: string}) {
    const width = 44;
    const chars = props.secret ? Array.from(props.value, () => "•") : Array.from(clean(props.value));
    if (!props.active) {
        const text = chars.length ? chars.join("") : (props.placeholder ?? "");
        return (
            <Text backgroundColor={color.raised} color={chars.length ? color.text : color.dim}>
                {fit(" " + text, width)}
            </Text>
        );
    }

    const start = Math.max(0, props.caret - width + 3);
    const before = chars.slice(start, props.caret).join("");
    const after = chars.slice(props.caret + 1).join("");
    const room = Math.max(0, width - 2 - Bun.stringWidth(before));
    return (
        <Text backgroundColor={color.selected} color={color.text}>
            {" " + before}
            <Text inverse>{chars[props.caret] ?? " "}</Text>
            <Text color={chars.length ? color.text : color.dim}>
                {room ? fit(chars.length ? after : (props.placeholder ?? ""), room) : ""}
            </Text>
        </Text>
    );
}

/**
 * Confirm a consequential action, optionally by typing the affected name.
 * @category ui
 */
export function Confirm(props: {title: string; text: string; label: string; typed?: string; run(): Promise<void>}) {
    const {close} = useShell();
    const cancel: Action = {label: "Cancel", run: async () => close()};
    const action: Action = {
        label: props.label,
        run: async (values) => {
            if (props.typed && values.name !== props.typed)
                throw new Error("Type " + props.typed + " exactly to confirm");
            await props.run();
        },
    };
    return (
        <Form
            actions={props.typed ? [action, cancel] : [cancel, action]}
            fields={props.typed ? [{name: "name", label: "Type the name", placeholder: props.typed}] : []}
            note={<Text color={color.text}>{props.text}</Text>}
            title={props.title}
            tone={color.warn}
        />
    );
}
