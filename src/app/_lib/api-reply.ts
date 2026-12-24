/**
 * An API reply's data and its error, or why there is none: a reply that isn't JSON, or no reply at all, is said so in
 * words. Shared by the site lookup (Phase 46) and the evidence clean-up's screens (Phase 49), which show the API's own
 * refusals rather than repeating its rules.
 */
export async function replyOf(response: Response): Promise<{ data: Record<string, unknown>; error: string }> {
    const data = (await response.json().catch(() => null)) as Record<string, unknown> | null;
    if (data === null) return { data: {}, error: response.ok ? "" : `the server answered ${response.status}, with no reason given` };
    return { data, error: response.ok ? "" : typeof data.error === "string" ? data.error : `refused (${response.status})` };
}

/**
 * A JSON POST, as every write under /api is (the proxy guards those). A request that never answered is an error, and
 * says so with `answered: false`: the server may still have done what was asked (Phase 49 item 31). So is an answer
 * whose start came (2xx) and whose body was cut off: what was done is just as unknown.
 * `onDone` is called when a 2xx status comes, before its body (TFP-329: a clear's status comes once it has removed, its
 * new numbers after), so the page can say it is updating them; `cutOff` says that status came and its body didn't, so
 * the work is known to have ended and only its result is missing. Never given a signal: a write already sent is never
 * cancelled, only reads are (items 48 and 52).
 */
export async function postJson(path: string, body: Record<string, unknown>, noAnswer: string, onDone?: () => void): Promise<{ data: Record<string, unknown>; error: string; answered: boolean; cutOff: boolean }> {
    const noReply = { data: {}, error: noAnswer, answered: false, cutOff: false };
    let response: Response;
    try {
        response = await fetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    } catch {
        return noReply;
    }
    if (response.ok) onDone?.();
    const reply = await replyOf(response);
    return response.ok && Object.keys(reply.data).length === 0 ? { ...noReply, cutOff: true } : { ...reply, answered: true, cutOff: false };
}
