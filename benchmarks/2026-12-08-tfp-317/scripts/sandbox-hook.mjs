// TFP-317: a resolve hook that sends gap-run.ts's import of the sandbox to sandbox-timed.mts, which times each
// runInSandbox call and keeps its connection log. Only that one import is redirected; the product's code is unchanged.
import { pathToFileURL } from "node:url";
import { join } from "node:path";

const TIMED = pathToFileURL(join(import.meta.dirname, "sandbox-timed.mts")).href;

export async function resolve(specifier, context, nextResolve) {
    if (specifier === "@/lib/sandbox/sandbox" && context.parentURL?.endsWith("/src/lib/gap-writer/gap-run.ts")) {
        return nextResolve(TIMED, context);
    }
    return nextResolve(specifier, context);
}
