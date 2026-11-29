/**
 * Phase 42 (TFP-202, batch 2 ruling 5): the environment a Playwright run
 * gets. A run's spec file can hold code a model wrote - gap tests, pool
 * candidates, promoted library entries - and a test runs in Node, so it can
 * read whatever environment the run inherits. Mr Onion's own environment
 * holds API keys, tokens and its settings (OPENAI_API_KEY and the rest of
 * .env.development, MRONION_* and TESTFORGE_*), none of which a test needs.
 *
 * So no run inherits it. A run gets only what Node, the Playwright CLI and
 * the browser need to start on this machine, named below, plus what
 * Mr Onion sets for that run on purpose (the interactive switch, the run's
 * login state, the JSON report's path). Everything else is left out.
 *
 * TFP-209: the proxy settings go through too, when set. A test can read them,
 * so a proxy URL with a password in it is within a test's reach.
 *
 * This keeps keys out of a test's reach; it is not a sandbox. A real one
 * (the tests run inside Docker) is for the post-Phase 42 review.
 */
import { underBothNames } from "@/lib/settings";

/** What the run's process needs to start: the OS, temp and home folders, locale, display, and Playwright's browsers. */
const PASSED_ON = new Set([
    // Windows
    "SYSTEMROOT", "WINDIR", "SYSTEMDRIVE", "COMSPEC", "PATHEXT", "PROGRAMDATA", "PROGRAMFILES", "PROGRAMFILES(X86)", "PROGRAMW6432",
    "COMMONPROGRAMFILES", "COMMONPROGRAMFILES(X86)", "COMMONPROGRAMW6432", "APPDATA", "LOCALAPPDATA", "USERPROFILE", "HOMEDRIVE", "HOMEPATH",
    "NUMBER_OF_PROCESSORS", "PROCESSOR_ARCHITECTURE", "OS",
    // Any OS
    "PATH", "HOME", "TEMP", "TMP", "TMPDIR", "LANG", "LC_ALL", "LC_CTYPE", "TZ", "CI",
    // Linux displays and fonts, for a headed or headless browser
    "DISPLAY", "WAYLAND_DISPLAY", "XDG_RUNTIME_DIR", "XAUTHORITY", "FONTCONFIG_PATH",
    // Where Playwright's browsers are installed, when not in the default place
    "PLAYWRIGHT_BROWSERS_PATH",
    // A proxy between this machine and the site, and the certificate it signs with
    "HTTP_PROXY", "HTTPS_PROXY", "NO_PROXY", "NODE_EXTRA_CA_CERTS",
]);

/**
 * The run's environment: the names above from `from` (matched without case, as Windows does), then `set`, each of
 * its settings under both names (Phase 48 Decision 8).
 */
export function runEnv(set: Record<string, string>, from: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
    // Next.js types every environment as having NODE_ENV; a run's doesn't need it.
    const env = {} as NodeJS.ProcessEnv;
    for (const [name, value] of Object.entries(from)) {
        if (value !== undefined && PASSED_ON.has(name.toUpperCase())) env[name] = value;
    }
    return { ...env, ...underBothNames(set) };
}

/** The settings runEnv passes on that can carry a proxy password in their address. */
const PROXY_NAMES = new Set(["HTTP_PROXY", "HTTPS_PROXY"]);

/**
 * TFP-309 (Phase 45, Gate A): the password in a proxy setting the run passes on, as written and decoded, so it is
 * redacted like a login password. A test can read the setting (TFP-209), so without this a test that prints it, or
 * fails with it in its message, would leave the password in the report. A setting written without a scheme
 * (`ops:secret@proxy:8080`, as curl takes it) is read as http. A proxy that carries a token as the user name, with no
 * password, counts that token. As for a login, a secret under 4 characters isn't redacted (redact.ts).
 */
export function proxySecrets(from: Record<string, string | undefined> = process.env): string[] {
    const secrets = new Set<string>();
    for (const [name, value] of Object.entries(from)) {
        if (!value || !PROXY_NAMES.has(name.toUpperCase())) continue;
        let url: URL;
        try {
            url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(value) ? value : `http://${value}`);
        } catch {
            continue;
        }
        const secret = url.password || url.username;
        if (!secret) continue;
        secrets.add(secret);
        try {
            secrets.add(decodeURIComponent(secret));
        } catch { /* not valid percent-encoding: as written only */ }
    }
    return [...secrets];
}
