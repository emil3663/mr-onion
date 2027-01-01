# Small items after 0.7.0

Date: 2026-12-25
Scope: three small tickets before the icon (D96): D90's fix, D92, and the
Allure upgrade. One at a time, in this order. None is a phase.

Status: **Proposed by the planning session; accepted when Emil sends the
pointer (2026-12-25).**

## TFP-333 — Two usability checks that judge the wrong thing (D90)

- **Priority:** P1 · **Labels:** `bug`, `templates`
- **Problem it solves:** D90's look (2026-12-25, read only) found both
  repeated failures on Mr Onion's own page are template errors. The
  planning session confirmed both in the code.
  - **"uses non-generic guidance text"** failed in 159 of 159 runs on a
    `role="switch"` checkbox: `getRole` (`dom-snapshot.ts`) goes by the
    input's type and never reads `role`, so the test looks for a checkbox
    that isn't there. "form element check" fails the same way (149 runs).
    The check also reads `textContent`, which is always empty for an
    input, so it could never find a generic label on one.
  - **"primary actions are reachable without scrolling"** takes the first
    five form or action elements in page order. Nothing makes them the
    primary ones: it failed on the "Fast" option, and never looked at
    "Generate test suite".
- **Scope:**
  - an element's own `role` is used when it has a valid one, else the
    role its type gives, for every element and not only inputs;
  - the guidance check reads what names the control: its label,
    `aria-label` or placeholder for a field, its accessible name for a
    button or link;
  - the scrolling check looks only at a form's submit button, and is
    written only where there is one. **It is a finding, not a failure:** a
    long form with its button at the end isn't broken, and usability
    improvements are findings (`docs/CI_INTEGRATION.md`).
- **Acceptance criteria:**
  - red first: a labelled switch with no id is found and passes; a field
    labelled "Click here" fails; a long form's submit button below the
    fold is a finding and the run still passes;
  - invalid, empty and several-valued `role` attributes behave as the
    browser treats them;
  - on Mr Onion's own page, a Standard usability and functional run in a
    temporary folder has neither false failure;
  - `check:template-unchanged` differs only in these checks, each
    difference read by hand;
  - both Toolshop copies: a usability run has no new failure that isn't
    real;
  - both patterns are recorded in `data/labelled-failures.md`.
- **Dependencies:** none.

## TFP-334 — Show Docker's own reason when a sandbox won't start (D92)

- **Priority:** P2 · **Labels:** `bug`, `sandbox`
- **Problem it solves:** `sandbox.ts` keeps the last two lines of Docker's
  message, a blank line and "Run 'docker run --help'…", so the tester
  reads "start Docker Desktop" with no cause. The proxy's start does the
  same.
- **Scope:** keep Docker's `docker: …` line, as `cpuRefusal` finds it, in
  both places. "Start Docker Desktop" is said only when Docker isn't
  answering.
- **Acceptance criteria:** red first with a real refusal from Docker (for
  example an image that doesn't exist); the reason is shown in the run's
  output and beside each Not run test; no home path or secret in it.
- **Dependencies:** none.

## TFP-335 — Upgrade Allure, clear the last two alerts

- **Priority:** P2 · **Labels:** `dependencies`
- **Problem it solves:** Dependabot's #147 (glob) and #150 (minimatch), both
  moderate and development only, wait on Allure
  (`dependency-upkeep-2026-11-08.md`, W1, W9 and W10). Allure 3.34.1 asks
  for glob 15.
- **Scope:** `allure` and what it brings, nothing else. Update W1, W9 and
  W10.
- **Acceptance criteria:** both alerts close; `npm audit` has none from
  this chain; a smoke and a regression Allure report are built and opened;
  `npm audit --omit=dev` stays at 0.
- **Dependencies:** none.

## Checks

- Each ticket: its related tests, `/ponytail-review` and a fresh-context
  `/code-review` before its PR.
- The full suites run once, after all three, and the nightly on `main`.
