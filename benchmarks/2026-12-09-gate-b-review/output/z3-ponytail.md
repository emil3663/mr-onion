**What this change does:** It gives the sandbox one way out to the network: a forward proxy in its own container. The proxy lets a connection through only to an exact allowed host:port pair, and only when the address is public. It reaches local targets through a relay on the host and keeps a capped log of refusals and connections. The request-cap fixture can now get its slot through that proxy.

Load I assumed: one tester's machine, one or a few runs at a time, and a hostile model-written test inside the container.

What held up when I attacked it:
- **DNS rebinding:** the proxy looks a name up once and connects to the address it checked.
- **IPv6, IP literals and other address tricks:** IPv4-mapped, NAT64, 6to4 and Teredo addresses are all refused. Anything outside 2000::/3 is refused too.
- **Redirects:** the proxy doesn't follow them.
- **Unlisted hosts and ports:** these are refused whether they come as plain HTTP or as `CONNECT`, including `host.docker.internal` on any port.
- **Mr Onion's own ports:** refused for any loopback name.
- **The relay:** it connects only to its one loopback port.
- **The retry:** only the connect is retried. A request is written only after a connect completes, so I found no way for a request to be sent twice.
- **The connection log:** it holds no path, query or header. Its write caps fit inside the reader's cap.

## Must fix

1. **A test can hide every refusal it caused** (Zone 3, with Zone 4's reader; **Medium**; `sandbox/proxy.mjs:116-124`, `src/lib/sandbox/network.ts:263`)
   - **What this is:** The proxy writes one line per refused host to `refused.jsonl`, up to 500 lines. Mr Onion reads that file back to name the blocked hosts in the results (Acceptance Criterion 3, "the results name the host").
   - **Problem:** The proxy caps the log by line count, but the reader caps it by size (256 KB), and `readSandboxOutput` refuses the whole file when it is too big. `parseAuthority` accepts up to 253 characters of almost anything, control characters included, and JSON writes each one as `\u0001` (6 bytes). So 200 raw `CONNECT`s from the test's Node code, each with a 253-character host of `\x01`, make about 310 KB. The whole log is then unread, `refused` is empty, and the real `blocked.example:443` is never named. The test at `network.test.ts:286` only uses short hosts, so it can't catch this.
   - **Fix:** In `refuse()`, keep a running byte count as well. When the next line would go past about 250 KB, write `{logFull}` and stop, just as at 500 lines. As a second guard, answer `CONNECT` with 400 when the host isn't host-name-shaped (the reader's `HOST_NAME` check, or `isIP`).
   - **If we skip it:** A model-written test can make the "blocked host is named" evidence disappear. Only a generic "log isn't read" note is left.

## Should fix

2. **The "no DNS" claim is never checked** (Zone 3, with Zone 2's network; **Medium**; `src/lib/sandbox/sandbox-network.test.ts:122-129`)
   - **What this is:** The Docker test "no way around the proxy from Node" fetches `example.com` and other addresses directly from the test's own Node code. The file header promises "no route, no DNS".
   - **Problem:** The check only asks that the error message starts with `refused`. If the internal network's DNS forwards to outside resolvers, the lookup works and only the connect fails, and the test still passes. A test could then leak data, such as a mounted signed-in session's cookie, as the name it looks up (`<value>.attacker.example`). I believe Docker 26 and later don't forward DNS on internal networks, but nothing here proves it, and Docker can't be run in this review.
   - **Fix:** Add one line to the spec: `await expect(require('node:dns').promises.lookup('example.com')).rejects.toThrow()`, or check that `error.cause.code` is `ENOTFOUND` or `EAI_AGAIN`.
   - **If we skip it:** An engine that forwards DNS opens a leak, and the gate stays green.

3. **The second half of Acceptance Criterion 3 is never tested in CI** (Zone 3; **Low**; `src/lib/sandbox/sandbox-network.test.ts:233-238`)
   - **What this is:** This is the only test for "a sandboxed test reaches local with-bugs, and passes where it passed on the host".
   - **Problem:** It skips unless the Toolshop is already answering on `localhost:4200` and `localhost:8091`. The nightly job (`nightly.yml`, ubuntu) never starts the Toolshop, so the test always skips there, and a skip doesn't make the night red. It runs only when someone runs the unit suite on their own machine with the Toolshop up.
   - **Fix:** Record the local run's output as this criterion's evidence in the gate record. Or make the nightly start the Toolshop, or fail instead of skip when a flag such as `REQUIRE_TOOLSHOP=1` is set.
   - **If we skip it:** A change that breaks the local route through the relay can go out with a green nightly.

4. **The plain-HTTP Host guard can be bypassed with `CONNECT`** (Zone 3; **Low**; `sandbox/proxy.mjs:193-196` against `265-330`)
   - **What this is:** For plain HTTP, the proxy replaces the `Host` header with the checked host, so a shared front end can't be asked for another site.
   - **Problem:** `CONNECT` is allowed to any allowed pair, port 80 included. A test's Node code can send `CONNECT shop.example:80`, then write `GET / HTTP/1.1` with `Host: other-site.example` inside the tunnel. The guard is skipped.
   - **Fix:** HTTPS already has the same gap through its TLS name (SNI), and the record lists that as "Not covered". Add port-80 tunnels to that list, and change the comment at lines 15-17 so it doesn't claim more. Don't block `CONNECT` to port 80, because Chromium tunnels `ws://` through `CONNECT`.
   - **If we skip it:** The code comment and the record claim a protection that a test's Node code can get around.

5. **A test-only switch that turns off a security guard lives in production code** (Zone 3; **Low**; `src/lib/sandbox/network.ts:105-120`)
   - **What this is:** `letOwnPortThroughForTests` adds ports to a module-wide set that `addOwn` skips. A port in that set is no longer refused as one of Mr Onion's own.
   - **Problem:** Nothing in `src/` calls it, but it is exported production state that removes the own-port refusal for the whole process. `sandbox-route.test.ts:43` turns it on and never turns it off.
   - **Fix:** Pass the ports in instead: `mrOnionOwnPorts(env, listening, through = new Set())`. The comparison fixture and `sandbox-route.test.ts` can pass them through `options.network`'s `own`. Then delete the module set and the export.
   - **If we skip it:** One stray import in a future change makes Mr Onion's own server reachable from the sandbox.

## Nice to have

6. **Helpers copied inside the zone** (Zone 3; **Low**, redundant)
   - **What this is:** The same small helper is written twice, in two files of this zone:
     - `showEndpoint` (`network.ts:97`) and `shownTarget` (`connections.ts:164`) are the same function.
     - The `HOST_NAME` pattern is written out in both `network.ts:240` and `connections.ts:30`.
     - `RELAY_LATE_MS` (`connections.ts:207`) repeats `LATE_MS` from `connection-log.mjs`.
   - **Problem:** If one copy changes and the other doesn't, the two log readers judge hosts differently.
   - **Fix:** Keep one of each in `network.ts` and import it in `connections.ts`. The copies between the `.mjs` and `.ts` files (`loggedCode`, `normalHost`, `CONNECTION_CAPS`) can stay, because the proxy image needs import-free JavaScript. The caps are already checked equal by a test.
   - **If we skip it:** Small drift risk only.

Verdict: fix 1 first, and add the one-line check in 2.
Lean: about 15 lines could go (finding 6, and the module set in 5).
Not checked: whether Docker's internal network forwards DNS on the engines used (nothing can be run in this review), and the request-cap slot server's own API, which a sandboxed test can reach with the token it is given.