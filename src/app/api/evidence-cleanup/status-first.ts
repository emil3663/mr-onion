/**
 * TFP-329 (item 59): a 200 whose status goes as soon as `head` is known (what was removed), and whose body, `head` with
 * `rest()`'s fields (the new numbers), once those are read. The page says "Updating the numbers..." between the two,
 * and the numbers need no second request. A space goes first: Next sends the status with a body's first chunk, and
 * flushes compression after each (node_modules/next/dist/server/pipe-readable.js); JSON allows space before a value.
 * `rest()` failing is said in the body's `error`, as the routes say any other failure after a delete.
 */
export function statusFirst(head: Record<string, unknown>, rest: () => Promise<Record<string, unknown>>, failed: (error: unknown) => string): Response {
    const encoder = new TextEncoder();
    const body = new ReadableStream<Uint8Array>({
        async start(controller) {
            controller.enqueue(encoder.encode(" "));
            const more = await rest().catch((error: unknown) => ({ error: failed(error) }));
            controller.enqueue(encoder.encode(JSON.stringify({ ...head, ...more })));
            controller.close();
        },
    });
    return new Response(body, { status: 200, headers: { "content-type": "application/json" } });
}
