/**
 * Describe one question for the operator: free text, hidden text or a list of choices.
 * @category cli
 */
export type Question = {
    message: string;
    initial?: string;
    required?: boolean;
    secret?: boolean;
    choices?: readonly string[];
};

/**
 * Report that the operator pressed Ctrl+C instead of answering.
 * @category cli
 */
export class PromptCancelled extends Error {
    override name = "PromptCancelled";
}

/**
 * Ask one question in the terminal and return the answer. The prompt is drawn on stderr.
 * @category cli
 */
export async function ask(question: Question) {
    // Scripted commands never ask, so they skip loading Ink.
    const {runPrompt} = await import("./ui/prompt.jsx");
    const answer = await runPrompt(question);
    if (answer === undefined) throw new PromptCancelled("Cancelled");

    return answer;
}

/**
 * Ask a yes or no question. An empty answer means no.
 * @category cli
 */
export async function confirm(message: string) {
    return /^y/i.test(await ask({message: message + " (y/N)"}));
}
