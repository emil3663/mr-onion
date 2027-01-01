import { homedir, tmpdir } from "node:os";

/**
 * TFP-334 (D92): what Docker said, for the tester to read: its `docker: ...` line, or another command's error line, or
 * else the last two lines. Docker ends a refusal with a blank line and "Run 'docker run --help' for more information",
 * which used to be all that was kept.
 */
export function dockerSaid(stderr: string): string {
    const lines = stderr.split("\n").map((line) => line.trim()).filter((line) => line !== "" && !/^Run 'docker .*--help'/.test(line));
    return withoutPaths(lines.find((line) => line.startsWith("docker: ")) ?? lines.find((line) => /^error\b/i.test(line)) ?? lines.slice(-2).join(" "));
}

/**
 * The text with this machine's home and temporary folders as "~", and no login in an address. Docker names a folder it
 * can't mount as it was given (C:\Users\ann), or as its engine sees it (/run/desktop/mnt/host/c/Users/ann).
 */
export function withoutPaths(text: string, folders: string[] = [tmpdir(), homedir()]): string {
    let shown = text.slice(0, 2000).replace(/\/\/[^/\s@]+@/g, "//[redacted]@");
    for (const folder of folders) {
        const names = folder.replace(/^[A-Za-z]:/, "").split(/[\\/]+/).filter(Boolean).map((name) => name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
        if (names.length > 0) shown = shown.replace(new RegExp(`(?:[A-Za-z]:|(?:/[\\w.-]+)*)[\\\\/]+${names.join("[\\\\/]+")}(?![\\w.-])`, "gi"), "~");
    }
    return shown;
}
