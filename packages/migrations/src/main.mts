import {Command} from "@commander-js/extra-typings";

import {initSecrets} from "./initSecrets.mjs";

const program = new Command("psgmc-migrations");
program
    .command("init-secrets")
    .description("Create missing local Docker secret files")
    .option("--directory <path>", "Secret directory", "/artifacts/.secrets")
    .action(({directory}) => {
        for (const name of initSecrets(directory)) console.log("Created " + name);
    });

try {
    program.parse();
} catch (error) {
    console.error(error instanceof Error ? error.message : "Migration failed");
    process.exitCode = 1;
}
