# TFP-315 Part 1: where each sandbox failure waited

100 runs of `run-pass.spec.ts` on the run route at the product's CPU setting
(2), host and sandbox in the same loop, 2026-12-05 03:12–04:46. Sandbox: 14
failures, each in a different run. Host: none. Nothing was refused.

| Test | Sandbox failures | Host failures | Ruling 6 reads it as |
|---|---|---|---|
| stand-in: the sign-in page has its form | 7 | 0 | sandbox-only |
| stand-in: a product page shows its name and price | 5 | 0 | sandbox-only |
| stand-in: the home page lists products from the API | 2 | 0 | sandbox-only |
| TFFU-001, TFFU-002 (the template's) | 0 | 0 | not seen |

Read from each failed side's kept trace (`trace: 'retain-on-failure'`, the
product's own config) and report. The traces stay out of the repo. A request
listed as "no response" has status -1 and send, wait and receive of -1:
Playwright records those timings only when a response arrives, so the trace
can't say whether the request stalled in the browser, the proxy, the relay or
the Toolshop. The proxy logs only "listening", and the Toolshop's :4200 is
`ng serve`, with no access log.

| Run | Test | Status | Where it waited | Requests with no response |
|---|---|---|---|---|
| 14 | sign-in page | timedOut (31.8 s) | `page.goto /auth/login`, waiting for "load" | 16 of 44: `@vite/client`, an app chunk, 14 `vite/deps` chunks |
| 15 | sign-in page | timedOut (35.3 s) | `page.goto /auth/login`, "load" | 21 of 45: `styles.css`, an image, an app chunk, `vite/deps` chunks |
| 19 | home page | timedOut (31.9 s) | `page.goto /`, "load" | 1 of 47: a `vite/deps` chunk |
| 23 | sign-in page | timedOut (32.1 s) | `page.goto /auth/login`, "load" | 5 of 46: 4 `vite/deps` chunks, Vite's `env.mjs` |
| 32 | sign-in page | timedOut (32.0 s) | `page.goto /auth/login`, "load" | 6 of 47: `vite/deps` chunks |
| 34 | sign-in page | timedOut (31.9 s) | `page.goto /auth/login`, "load" | 4 of 47: `vite/deps` chunks |
| 43 | sign-in page | timedOut (31.9 s) | `page.goto /auth/login`, "load" | 5 of 47: `vite/deps` chunks |
| 45 | product page | timedOut (40.3 s) | `page.goto /`: `net::ERR_ABORTED; maybe frame was detached?` | 1 of 1: the page itself, `:4200/` |
| 53 | product page | timedOut (42.4 s) | `page.goto /`: `net::ERR_ABORTED; maybe frame was detached?` | 1 of 1: the page itself, `:4200/` |
| 61 | product page | timedOut (31.8 s) | `page.goto /`, "load" | 2 of 47: app chunks |
| 68 | product page | timedOut (32.0 s) | `locator.click` on the first product name, never shown | 1 of 56: `products.module` chunk |
| 73 | home page | timedOut (31.9 s) | `page.goto /`, "load" | 23 of 43: `styles.css`, an image, app chunks, `vite/deps` chunks |
| 88 | product page | failed (8.7 s) | `expect(product-name).toBeVisible()`, 5 s | 2 of 82: the API's `:8091/products/<id>` and `/related` |
| 98 | sign-in page | timedOut (35.4 s) | `page.goto /auth/login`, "load" | 15 of 45: `@vite/client`, `styles.css`, an app chunk, `vite/deps` chunks |

In every failure, each request that did get a response took at most 267 ms.
The longest per failure was 76–267 ms; runs 45 and 53 had none.

Also seen: in the listener dry pair (2026-12-05, 4 CPUs, before the build), the
sandbox side's "a product page shows its name and price" timed out the same
way, with 10 `vite/deps` chunks without a response.
