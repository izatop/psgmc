import {main, runtime} from "@typesec/runtime";
import {setTracerOptions} from "@typesec/tracer";

import {execute} from "./index.mjs";

// Lifecycle messages go to stdout, which belongs to the JSON results.
setTracerOptions({verbose: 0});

await main(async () => {
    await execute(process.argv.slice(2));

    return null;
});

// An interrupted command can leave a connection or stdin open.
if (runtime().signal.aborted) process.exit();
