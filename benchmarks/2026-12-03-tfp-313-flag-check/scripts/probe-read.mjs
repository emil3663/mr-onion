// Reads a probe's stream-json: the init's plugin entries in full, every hook event, and where "ponytail" appears.
import { readFileSync } from "node:fs";
import { homedir } from "node:os";

const home = homedir();
const mask = (s) => s.split(home).join("<home>").split(home.replace(/\\/g, "\\\\")).join("<home>");
for (const file of process.argv.slice(2)) {
    console.log(`=== ${file.replace(/^.*[\\/]/, "")}`);
    for (const line of readFileSync(file, "utf8").split("\n")) {
        let e;
        try { e = JSON.parse(line); } catch { continue; }
        if (e.subtype === "init") {
            console.log("init.plugins:", mask(JSON.stringify(e.plugins)));
            for (const key of Object.keys(e)) {
                const value = JSON.stringify(e[key]);
                if (/ponytail/i.test(value) && key !== "plugins") console.log(`init.${key} mentions ponytail:`, mask(value).slice(0, 300));
            }
        }
        if (e.subtype === "hook_started" || e.subtype === "hook_response") {
            const { uuid, session_id, ...rest } = e;
            console.log(e.subtype, mask(JSON.stringify(rest)).slice(0, 400));
        }
        if (e.type === "assistant" || e.type === "result") {
            const text = JSON.stringify(e.type === "result" ? e.result : e.message.content);
            if (/ponytail/i.test(text)) console.log(`${e.type} mentions ponytail`);
        }
    }
}

