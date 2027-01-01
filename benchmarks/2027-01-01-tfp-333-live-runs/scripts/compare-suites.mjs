// What differs between two outputs of generate-suites.mjs, test by test, by name; numbering (TFxx-NNN) aside.
//   node compare-suites.mjs <before.json> <after.json>
// Lines outside any test are compared too, so nothing can differ unseen.
import { readFileSync } from "node:fs";

const [before, after] = process.argv.slice(2).map((file) => JSON.parse(readFileSync(file, "utf8")));
function split(code) {
    const tests = new Map();
    const outside = [];
    let test = null;
    for (const line of code.replace(/\bTF[A-Z]{2}-\d+: /g, "").split("\n")) {
        const start = /^(\s*)test\((['"`])((?:\\.|(?!\2)[^\\])*)\2/.exec(line);
        // A test also ends where the next one starts: some close at another indent than they open at.
        if (start) {
            let name = start[3].replace(/\\'/g, "'");
            for (let n = 2; tests.has(name); n++) name = `${start[3].replace(/\\'/g, "'")} #${n}`;
            test = { indent: start[1], lines: [] };
            tests.set(name, test);
        }
        if (!test) outside.push(line);
        else {
            test.lines.push(line);
            if (line === `${test.indent}});`) test = null;
        }
    }
    return { tests: new Map([...tests].map(([name, { lines }]) => [name, lines.join("\n")])), outside: outside.filter((line) => line.trim() !== "").join("\n") };
}
for (const label of Object.keys(before)) {
    const [a, b] = [split(before[label]), split(after[label])];
    const removed = [...a.tests.keys()].filter((name) => !b.tests.has(name));
    const added = [...b.tests.keys()].filter((name) => !a.tests.has(name));
    const changed = [...a.tests.keys()].filter((name) => b.tests.has(name) && a.tests.get(name) !== b.tests.get(name));
    console.log(`\n## ${label}\n${a.tests.size} tests -> ${b.tests.size}; ${a.tests.size - removed.length - changed.length} identical; code outside tests ${a.outside === b.outside ? "identical" : "DIFFERS"}`);
    for (const [what, names] of [["removed", removed], ["added", added], ["changed", changed]]) {
        console.log(`${what} (${names.length})`);
        for (const name of names) console.log(`  - ${name}`);
    }
}
