/**
 * Which rules a generated suite's text was written under. Raise it when those rules change: a suite written under
 * earlier ones is no longer taken as the server's own (provenance.ts), and a saved test nobody edited whose page
 * text got out of its place is written again (site-suites/reuse.ts).
 */
export const TEXT_RULES = 2;

/** The characters that end a line in JavaScript, and so end a string, a regular expression or a comment. */
const LINE_BREAKS: Record<string, string> = { "\n": "\\n", "\r": "\\r", "\u2028": "\\u2028", "\u2029": "\\u2029" };
const escapeLineBreaks = (value: string) => value.replace(/[\n\r\u2028\u2029]/g, (character) => LINE_BREAKS[character]);

export function escapeForSingleQuotedString(value: string) {
    return escapeLineBreaks(value.replace(/\\/g, "\\\\").replace(/'/g, "\\'"));
}

/** A value inside a `//` comment of generated code: on one line, whatever it holds. */
export function commentText(value: string) {
    return value.replace(/[\n\r\u2028\u2029]+/g, " ");
}

/** A regular expression literal matching the value as written. */
export function regExpLiteral(value: string, flags = "") {
    return `/${escapeLineBreaks(escapeForRegExpLiteral(value).replace(/\//g, "\\/"))}/${flags}`;
}

/** A check's template with its placeholders filled in one pass, so a value holding a placeholder's name or a `$&` stays as it is. */
export function fillPlaceholders(template: string, values: Record<string, string>) {
    return template.replace(new RegExp(Object.keys(values).join("|"), "g"), (placeholder) => values[placeholder]);
}

/**
 * A CSS selector as a single-quoted JS string literal for generated code.
 * Values inside the selector must already be escaped for CSS
 * (escapeForDoubleQuotedSelector); this then escapes the whole selector for
 * the JS string. Skipping this step broke generated code for any value
 * containing ' and halved every backslash.
 */
export function quoteSelector(selector: string) {
    return `'${escapeForSingleQuotedString(selector)}'`;
}

export function escapeForDoubleQuotedSelector(value: string) {
    return value.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}

/** For a pattern written as a string (`new RegExp('...')`); a literal needs regExpLiteral. */
export function escapeForRegExpLiteral(value: string) {
    return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function toSentenceCase(value: string) {
    if (!value) {
        return "Generated scenario";
    }

    return value.charAt(0).toUpperCase() + value.slice(1);
}

export function summarizeDescription(description: string) {
    const cleaned = description.replace(/\s+/g, " ").trim();
    if (!cleaned) {
        return "Generated scenario";
    }

    return cleaned.length > 80 ? `${cleaned.slice(0, 77)}...` : cleaned;
}

export function includesAny(text: string, keywords: string[]) {
    return keywords.some((keyword) => {
        if (/^[a-z0-9]+$/i.test(keyword)) {
            return new RegExp(`\\b${escapeForRegExpLiteral(keyword)}\\b`, "i").test(text);
        }

        return text.includes(keyword);
    });
}
