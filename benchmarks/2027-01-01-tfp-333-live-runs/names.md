# The tests by name, before and after

Written by `scripts/compare-runs.mjs` from `records/`.

| Site | Tests before | Tests after | Failed before | Failed after | Failing in both | No longer failing | Newly failing |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Mr Onion's own page | 96 | 95 | 25 | 23 | 23 | 2 | 0 |
| Toolshop, clean | 354 | 355 | 17 | 17 | 17 | 0 | 0 |
| Toolshop, with-bugs | 365 | 365 | 62 | 62 | 62 | 0 | 0 |

## Mr Onion's own page

Before: commit `65d0d1b`, run 58bf3684-04b0-444f-bf70-060760237029. After: commit `a7981cb`, run eb4824e8-50b9-4a21-be20-75a0ae275ab4.

**Tests removed (1):**

- usability: primary actions are reachable without scrolling at desktop viewport (Passed)

**Tests added (0):**

None.

**Same name, other status (2):**

- form element check: on [input] (Failed to Passed)
- usability: on [input] uses non-generic guidance text (Failed to Passed)

**Newly failing (0):**

None.

**No longer failing (2):**

- form element check: on [input]
- usability: on [input] uses non-generic guidance text

**Failing before and after (23):**

- navigation links land where their text says, from /
- action element check: Stop crawl [button]
- action element check: Select by page type [button]
- action element check: Select all [button]
- action element check: Clear selection [button]
- action element check: Select visible [button]
- action element check: Generate test suite [button]
- action element check: Run suite [button]
- action element check: Add to Test Explorer [button]
- navigation link health: Mr Onion
- link types: internal, external, anchor, mailto, and download links are classified correctly
- visual representation: links are distinguishable from surrounding text
- visited style configuration: stylesheet defines visited-link styling when same-origin rules are inspectable
- action element check: Look up [Type or paste the site's address. Mr Onion finds that exact site (its scheme, host and port), never a list of sites.] [button]
- navigation link health: Mr Onion #2
- link types: internal, external, anchor, mailto, and download links are classified correctly #2
- visual representation: links are distinguishable from surrounding text #2
- visited style configuration: stylesheet defines visited-link styling when same-origin rules are inspectable #2
- action element check: Use this name [Only candidates that meet the promotion rule are offered: they passed the gates on every run, and either caught a real defect or ran on 3 sites with no unlabelled failure.] [button]
- navigation link health: Mr Onion #3
- link types: internal, external, anchor, mailto, and download links are classified correctly #3
- visual representation: links are distinguishable from surrounding text #3
- visited style configuration: stylesheet defines visited-link styling when same-origin rules are inspectable #3

## Toolshop, clean

Before: commit `65d0d1b`, run eb49925f-dc17-44e3-97e8-1ae54b643e61. After: commit `a7981cb`, run c8114adf-eaa0-438d-bbbb-dba8e5372829.

**Tests removed (1):**

- usability: primary actions are reachable without scrolling at desktop viewport (Passed)

**Tests added (2):**

- usability: a form's submit button is reachable without scrolling at desktop viewport (recorded as a finding when not) (Passed)
- usability: Name (A - Z)Name (Z - A)Price (High - Low)Price (Low - High)CO₂ Rating (A - E)CO₂ Rating (E - A) [select] uses non-generic guidance text (Passed)

**Same name, other status (0):**

None.

**Newly failing (0):**

None.

**No longer failing (0):**

None.

**Failing before and after (17):**

- link types: internal, external, anchor, mailto, and download links are classified correctly
- visited style configuration: stylesheet defines visited-link styling when same-origin rules are inspectable
- / passes the WCAG 2.2 A and AA scan
- link types: internal, external, anchor, mailto, and download links are classified correctly #2
- visited style configuration: stylesheet defines visited-link styling when same-origin rules are inspectable #2
- /product/\<id\> passes the WCAG 2.2 A and AA scan
- link types: internal, external, anchor, mailto, and download links are classified correctly #3
- visited style configuration: stylesheet defines visited-link styling when same-origin rules are inspectable #3
- /category/hand-tools groups its checkboxes and radio buttons
- /category/hand-tools passes the WCAG 2.2 A and AA scan
- visited style configuration: stylesheet defines visited-link styling when same-origin rules are inspectable #4
- /auth/register passes the WCAG 2.2 A and AA scan
- visited style configuration: stylesheet defines visited-link styling when same-origin rules are inspectable #5
- visited style configuration: stylesheet defines visited-link styling when same-origin rules are inspectable #6
- /auth/login passes the WCAG 2.2 A and AA scan
- visited style configuration: stylesheet defines visited-link styling when same-origin rules are inspectable #7
- visited style configuration: stylesheet defines visited-link styling when same-origin rules are inspectable #8

## Toolshop, with-bugs

Before: commit `65d0d1b`, run 339ee20c-9467-4e10-a9a3-41b8b1a45ec6. After: commit `a7981cb`, run 64f4907c-5f99-4fcf-810b-5905258f2a7a.

**Tests removed (1):**

- usability: primary actions are reachable without scrolling at desktop viewport (Passed)

**Tests added (1):**

- usability: a form's submit button is reachable without scrolling at desktop viewport (recorded as a finding when not) (Passed)

**Same name, other status (0):**

None.

**Newly failing (0):**

None.

**No longer failing (0):**

None.

**Failing before and after (62):**

- link health: linked routes draw a page, not the app's "not found" view
- link health: linked routes draw a page, not the app's "not found" view #2
- link health: linked routes draw a page, not the app's "not found" view #3
- link health: linked routes draw a page, not the app's "not found" view #4
- link health: linked routes draw a page, not the app's "not found" view #5
- link health: linked routes draw a page, not the app's "not found" view #6
- link health: linked routes draw a page, not the app's "not found" view #7
- link health: linked routes draw a page, not the app's "not found" view #8
- sort options order the items on /#/
- filters send and respect the chosen values on /#/
- quantity steppers change the value by one on /#/product/6
- sort options order the items on /#/category/hand-tools
- navigation links land where their text says, from /#/
- accessible name and role: Name (A - Z)Name (Z - A)Price (High - Low)Price (Low - High)CO₂ Rating (Best First)CO₂ Rating (Worst First) [select]
- link types: internal, external, anchor, mailto, and download links are classified correctly
- visited style configuration: stylesheet defines visited-link styling when same-origin rules are inspectable
- anchor links point to existing in-page targets
- form element check: 1 [Ergonomic claw hammer featuring an advanced shock reduction grip system that absorbs up to 70% of impact vibrations, protecting your wrist, elbow, and shoulder during prolonged nailing sessions. The 450g carbon steel head is precision-balanced and heat-treated for maximum hardness, ensuring accurate nail driving with minimal effort on every swing. The curved claw design effortlessly removes nails without damaging surrounding wood surfaces, making it equally useful for construction and renovation work. A fiberglass-reinforced handle combines lightweight strength with exceptional durability that far outlasts traditional wooden handles. The overmolded soft-grip zone conforms to your hand shape for a custom-feeling, fatigue-free hold throughout long working days. Recommended for professional framing, carpentry, and renovation projects where operator comfort matters as much as striking performance.] [input]
- link types: internal, external, anchor, mailto, and download links are classified correctly #2
- visited style configuration: stylesheet defines visited-link styling when same-origin rules are inspectable #2
- /#/product/6 has no overlapping controls
- /#/product/6 shows every image it loads
- every form field has an accessible name: /#/product/6
- /#/product/6 passes the WCAG 2.2 A and AA scan
- link types: internal, external, anchor, mailto, and download links are classified correctly #3
- visited style configuration: stylesheet defines visited-link styling when same-origin rules are inspectable #3
- /#/category/hand-tools shows every image it loads
- /#/category/hand-tools groups its checkboxes and radio buttons
- anchor links point to existing in-page targets #3
- every form field has an accessible name: /#/category/hand-tools
- /#/category/hand-tools passes the WCAG 2.2 A and AA scan
- form element check: Your password * [Password] [input]
- link types: internal, external, anchor, mailto, and download links are classified correctly #4
- visited style configuration: stylesheet defines visited-link styling when same-origin rules are inspectable #4
- /#/auth/register shows every image it loads
- /#/auth/register is tabbed through in reading order
- /#/auth/register passes the WCAG 2.2 A and AA scan
- api element check: First nameLast nameEmail addressSubjectSelect a subjectCustomer serviceWebmasterReturnError 101: Subject not foundPaymentsWarrantyStatus of my orderError 202: Translation errorMessage AttachmentOnly files with the txt, pdf or jpg extension are allowed, and files must be smaller than 500KB. [Contact] [form]
- link types: internal, external, anchor, mailto, and download links are classified correctly #5
- visited style configuration: stylesheet defines visited-link styling when same-origin rules are inspectable #5
- option lists show no error text on /#/contact
- /#/contact shows every image it loads
- /#/contact is tabbed through in reading order
- /#/contact passes the WCAG 2.2 A and AA scan
- form element check: Your password * [Login] [input]
- link types: internal, external, anchor, mailto, and download links are classified correctly #6
- visited style configuration: stylesheet defines visited-link styling when same-origin rules are inspectable #6
- /#/auth/login shows every image it loads
- /#/auth/login is tabbed through in reading order
- /#/auth/login passes the WCAG 2.2 A and AA scan
- link types: internal, external, anchor, mailto, and download links are classified correctly #7
- visited style configuration: stylesheet defines visited-link styling when same-origin rules are inspectable #7
- /#/auth/forgot-password shows every image it loads
- /#/auth/forgot-password passes the WCAG 2.2 A and AA scan
- link types: internal, external, anchor, mailto, and download links are classified correctly #8
- visited style configuration: stylesheet defines visited-link styling when same-origin rules are inspectable #8
- /#/chainsaws shows every image it loads
- /#/chainsaws passes the WCAG 2.2 A and AA scan
- /#/ shows every image it loads
- /#/ groups its checkboxes and radio buttons
- every form field has an accessible name: /#/
- /#/ passes the WCAG 2.2 A and AA scan
