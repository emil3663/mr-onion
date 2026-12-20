import { randomBytes } from "node:crypto";
import { rename, rm, writeFile } from "node:fs/promises";

/** Windows refuses a rename over a file another rename is replacing at that moment: EPERM, EACCES or EBUSY, briefly. */
const RENAME_BUSY = new Set(["EPERM", "EACCES", "EBUSY"]);
const RENAME_TRIES = 20;

/**
 * TFP-322 (D73 finding 2): writes `text` to a temporary file of this save's own (the process id plus a random id) and
 * renames it over `target`, so a failed write never leaves a truncated file, and two saves at once, in one process or
 * two, never share a temporary file. The last rename wins, each file whole. A rename Windows refuses while another is
 * replacing the target is tried again (for about 1 s in all). A save that fails removes its temporary file before
 * the error goes on.
 */
export async function writeFileAtomic(target: string, text: string): Promise<void> {
    const temporary = `${target}.${process.pid}.${randomBytes(6).toString("hex")}.tmp`;
    try {
        await writeFile(temporary, text, "utf8");
        for (let attempt = 1; ; attempt++) {
            try {
                await rename(temporary, target);
                return;
            } catch (error) {
                const code = (error as NodeJS.ErrnoException).code ?? "";
                if (!RENAME_BUSY.has(code) || attempt >= RENAME_TRIES) throw error;
                await new Promise((resolve) => setTimeout(resolve, 5 * attempt));
            }
        }
    } catch (error) {
        await rm(temporary, { force: true }).catch(() => undefined);
        throw error;
    }
}
