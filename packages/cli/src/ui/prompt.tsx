import {runtime} from "@typesec/runtime";
import {Box, render, Text, useApp, useInput} from "ink";
import {useEffect, useRef, useState} from "react";

import type {Question} from "../prompt.mjs";
import {clean, color} from "./theme.mjs";

function Prompt({question, onAnswer}: {question: Question; onAnswer(value: string): void}) {
    const {exit} = useApp();
    const {message, initial = "", required, secret, choices} = question;
    const {current} = useRef({text: "", at: 0, error: "", done: false});
    const [, redraw] = useState(0);
    const submit = () => {
        const value = choices ? choices[current.at]! : current.text || initial;
        if (required && !value.trim()) {
            current.error = "A value is required";
            return;
        }

        current.done = true;
        onAnswer(value);
    };
    const move = (step: number) => {
        if (choices) current.at = (current.at + step + choices.length) % choices.length;
    };

    // Exit after the answer is drawn, so it stays on the screen.
    useEffect(() => {
        if (current.done) exit();
    }, [current.done]);

    useInput((input, key) => {
        if (current.done) return;
        current.error = "";

        if (key.ctrl) {
            if (input === "c") exit();
            else if (input === "u") current.text = "";
        } else if (key.return) submit();
        else if (key.upArrow) move(-1);
        else if (key.downArrow) move(1);
        else if (key.backspace || key.delete) current.text = Array.from(current.text).slice(0, -1).join("");
        else {
            // A slow connection can deliver an answer and Enter in one chunk.
            for (const part of input.split(/(\p{Cc})/u)) {
                if (current.done) break;
                if (part === "\u0003") {
                    exit();
                    break;
                }

                if (part === "\r" || part === "\n") submit();
                else if (part === "\u007f" || part === "\b") {
                    current.text = Array.from(current.text).slice(0, -1).join("");
                } else if (!choices) current.text += part.replace(/\p{Cc}/gu, "");
            }
        }

        redraw((n) => n + 1);
    });

    return (
        <Box flexDirection="column">
            <Text>
                <Text color={color.focus}>? </Text>
                <Text bold>{clean(message)}: </Text>
                {!choices && (
                    <>
                        {secret ? "•".repeat(Array.from(current.text).length) : clean(current.text)}
                        {!current.text && initial && <Text color={color.dim}>{clean(initial)}</Text>}
                        {!current.done && <Text inverse> </Text>}
                    </>
                )}
                {choices && current.done && clean(choices[current.at]!)}
            </Text>
            {!current.done &&
                choices?.map((choice, i) => (
                    <Text key={choice} bold={i === current.at} color={i === current.at ? color.focus : undefined}>
                        {(i === current.at ? "❯ " : "  ") + clean(choice)}
                    </Text>
                ))}
            {current.error && <Text color={color.danger}>{current.error}</Text>}
        </Box>
    );
}

/**
 * Draw one question on stderr and return the answer, or undefined after Ctrl+C.
 * @category ui
 */
export async function runPrompt(question: Question) {
    let answer: string | undefined;

    // Ink disables echo only after it draws the first frame. A fast answer would show a password.
    process.stdin.setRawMode(true);
    const app = render(<Prompt onAnswer={(value) => void (answer = value)} question={question} />, {
        stdout: process.stderr,
        exitOnCtrlC: false,
        interactive: true,
    });

    const {signal} = runtime();
    const stop = () => app.unmount();
    signal.addEventListener("abort", stop, {once: true});

    try {
        await app.waitUntilExit();
    } finally {
        signal.removeEventListener("abort", stop);
    }

    return answer;
}
