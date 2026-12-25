import {Command} from "@commander-js/extra-typings";
import {main} from "@typesec/runtime";
import {setTracerOptions} from "@typesec/tracer";

import {initSecrets} from "./initSecrets.mjs";

// Keep the output to the names of the created files.
setTracerOptions({verbose: 0});

const program = new Command("psgmc-migrations");
program
    .command("init-secrets")
    .description("Create missing local Docker secret files")
    .option("--directory <path>", "Secret directory", "/artifacts/.secrets")
    .action(({directory}) => {
        for (const name of initSecrets(directory)) {
            console.log("Created " + name);
        }
    });

await main(() => {
    try {
        program.parse();
    } catch (error) {
        console.error(error instanceof Error ? error.message : "Migration failed");
        process.exitCode = 1;
    }

    return null;
});
