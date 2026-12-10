// TFP-318: what a full unit run's log says, read from node --test's own spec output.

/** node --test's own summary and its "failing tests" section: where each failed, its title and first error line. */
export function readSuite(text) {
    const count = (name) => {
        const match = text.match(new RegExp(`^ℹ ${name} (\\d+)$`, "m"));
        return match ? Number(match[1]) : null;
    };
    const failures = [];
    const lines = text.split(/\r?\n/);
    const start = lines.findIndex((line) => line.startsWith("✖ failing tests:"));
    if (start !== -1) {
        for (let i = start + 1; i < lines.length; i++) {
            const at = lines[i].match(/^test at (.+)$/);
            if (!at) continue;
            const title = (lines[i + 1] ?? "").match(/^\s*✖ (.*?)(?: \([\d.]+m?s\))?$/)?.[1] ?? lines[i + 1] ?? "";
            // Only this failure's own block (up to the next "test at" line), and only its indented lines: npm writes
            // its own lines, unindented, to the same log after the section.
            let error = "";
            for (let j = i + 2; j < lines.length && !lines[j].startsWith("test at "); j++) {
                if (/^\s+\S/.test(lines[j]) && !/^\s*[+-] ?(actual|expected)/.test(lines[j])) {
                    error = lines[j].trim();
                    break;
                }
            }
            failures.push({ at: at[1].replace(/\\/g, "/"), title, error });
        }
    }
    const skips = lines.filter((line) => /^\s*﹣ /.test(line)).map((line) => line.trim());
    return { counts: { tests: count("tests"), pass: count("pass"), fail: count("fail"), cancelled: count("cancelled"), skipped: count("skipped") }, failures, skips };
}
