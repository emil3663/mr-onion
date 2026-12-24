import http from "node:http";
import type { AddressInfo } from "node:net";

/**
 * TFP-329 (items 48 and 52): the app behind a pass-through that holds chosen replies, so a count or a delete takes as
 * long as a big folder's would, on real connections. A held reply keeps one of the browser's six connections to the
 * server busy, as a slow count does; a reply stood in for by Playwright's page.route doesn't, so it can't show item 48.
 * `slow(method, path)` says how long a request is held before it reaches the app (`request`: closed by the browser
 * meanwhile, it never does), how long from its arrival its status is held (`head`), then how long after that its body
 * (`body`); or that it fails, 500, once `head` has passed (`fail`); or that the connection drops once its status has
 * gone, before its body (`cut`). Every request is logged, `cancelled` saying the browser closed it before its reply
 * ended, and `forwarded` whether it reached the app. Used by the regression suite and the owner's first look.
 */
export interface Slowed {
    head: number;
    request?: number;
    body?: number;
    fail?: boolean;
    cut?: boolean;
}
export interface Passed {
    method: string;
    path: string;
    arrived: number;
    ended: number | null;
    cancelled: boolean;
    forwarded: boolean;
    status: number | null;
}

export async function slowProxy(target: string, slow: (method: string, path: string) => Slowed | null, port = 0) {
    const upstream = new URL(target);
    const agent = new http.Agent({ keepAlive: true, maxSockets: Infinity });
    const passed: Passed[] = [];
    const timers = new Set<NodeJS.Timeout>();
    const until = (at: number) => new Promise<void>((resolve) => {
        const timer = setTimeout(() => {
            timers.delete(timer);
            resolve();
        }, Math.max(0, at - Date.now()));
        timers.add(timer);
    });

    const server = http.createServer((req, res) => {
        const entry: Passed = { method: req.method ?? "GET", path: req.url ?? "/", arrived: Date.now(), ended: null, cancelled: false, forwarded: false, status: null };
        passed.push(entry);
        let gone = false;
        res.on("close", () => {
            gone = true;
            if (!res.writableFinished) entry.cancelled = true;
        });
        res.on("finish", () => {
            entry.ended = Date.now();
        });
        const held = slow(entry.method, entry.path);
        // The body is read now, so a request held on its way is sent whole once it goes.
        const body: Buffer[] = [];
        req.on("data", (chunk: Buffer) => body.push(chunk));
        req.on("end", () => void (held?.request ? until(entry.arrived + held.request) : Promise.resolve()).then(() => {
            if (gone) return;
            entry.forwarded = true;
            forward.end(Buffer.concat(body));
        }));
        const forward = http.request({ host: upstream.hostname, port: upstream.port, method: req.method, path: req.url, headers: req.headers, agent }, async (up) => {
            if (held) await until(entry.arrived + held.head);
            if (gone) return void up.resume();
            if (held?.fail) {
                up.resume();
                entry.status = 500;
                res.writeHead(500, { "content-type": "application/json" });
                return void res.end(JSON.stringify({ error: "held and failed by the test's proxy" }));
            }
            entry.status = up.statusCode ?? 502;
            res.writeHead(entry.status, up.headers);
            res.flushHeaders();
            if (held?.cut) {
                up.resume();
                return void setTimeout(() => res.socket?.destroy(), 200);
            }
            if (!held?.body) return void up.pipe(res);
            const headAt = Date.now();
            const chunks: Buffer[] = [];
            for await (const chunk of up) chunks.push(chunk as Buffer);
            await until(headAt + held.body);
            if (!gone) res.end(Buffer.concat(chunks));
        });
        forward.on("error", (error) => {
            if (!res.headersSent) res.writeHead(502);
            res.end(String(error));
        });
    });
    // A port in use rejects (EADDRINUSE), so the caller can stop cleanly; it isn't an unhandled 'error' event.
    await new Promise<void>((resolve, reject) => {
        server.once("error", reject);
        server.listen(port, "127.0.0.1", () => {
            server.off("error", reject);
            resolve();
        });
    });
    const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    return {
        url,
        passed,
        close: async () => {
            for (const timer of timers) clearTimeout(timer);
            server.closeAllConnections();
            agent.destroy();
            await new Promise<void>((resolve) => server.close(() => resolve()));
        },
    };
}
