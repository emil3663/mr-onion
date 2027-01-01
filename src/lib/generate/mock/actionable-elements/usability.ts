import { escapeForSingleQuotedString } from "../format";
import {
    buildLocatorExpression,
    findMatchingProfilePage,
    getActionableElementDisplayName,
} from "../locators";
import type { ActionableElementDetail, ContentProfile } from "../types";

const GENERIC_GUIDANCE_TEXT = ["submit", "click here", "ok", "button", "click", "link", "here"];
const FIELD_TYPES = ["input", "select", "textarea"];
const DESKTOP_FOLD_HEIGHT_PX = 900;

/** A field however it is named (TFP-333: aria-label too); a button (an image one too) or link only when a <label> names it. */
function isNamedControl({ elementType, locator }: ActionableElementDetail) {
    return Boolean(locator.label || locator.placeholder || (FIELD_TYPES.includes(elementType) && locator.inputType !== "image" && locator.name));
}

/**
 * TFP-059: two claims specific to usability rather than existence: a control's name isn't a context-free generic
 * label, and a form can be sent without scrolling at desktop size.
 *
 * TFP-333 (D90): the first reads the control's accessible name (its label, aria-label or placeholder), where it read
 * `textContent`, always empty for an input. The second looks only at forms' submit buttons, where it took the first
 * five form or action elements for the primary ones, and is a finding: a long form with its button at the end isn't
 * broken.
 */
export function buildUsabilityElementTests(
    contentProfile: ContentProfile | null,
    path = "/"
) {
    const matchingPage = findMatchingProfilePage(contentProfile, path);
    const escapedPath = escapeForSingleQuotedString(path);

    const tests = (matchingPage?.actionableElements ?? []).slice(0, 50).filter(isNamedControl).map((element) => {
        const name = escapeForSingleQuotedString(getActionableElementDisplayName(element));
        return `  test('usability: ${name} [${element.elementType}] uses non-generic guidance text', async ({ page }) => {
    await page.goto('${escapedPath}');
    await page.waitForLoadState('domcontentloaded');

    const locator = ${buildLocatorExpression(element)};
    await expect(locator, '${name} is named only by a generic, context-free label instead of guidance specific to what it does').not.toHaveAccessibleName(/^\\s*(${GENERIC_GUIDANCE_TEXT.join("|")})\\s*$/i);
  });`;
    });

    if (matchingPage?.showsSubmitButton) {
        tests.push(`  test('usability: a form\\'s submit button is reachable without scrolling at desktop viewport (recorded as a finding when not)', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: ${DESKTOP_FOLD_HEIGHT_PX} });
    await page.goto('${escapedPath}');
    await page.waitForLoadState('domcontentloaded');

    // The first submit button shown of each form, wherever it is on the page.
    const buttons = await page.locator('button, input[type="submit"], input[type="image"]').evaluateAll((nodes) => {
      const seen = new Set<HTMLFormElement>();
      return (nodes as Array<HTMLButtonElement | HTMLInputElement>).flatMap((node) => {
        const box = node.getBoundingClientRect();
        if (!node.form || seen.has(node.form) || !['submit', 'image'].includes(node.type) || box.width === 0 || box.height === 0 || getComputedStyle(node).visibility === 'hidden') return [];
        seen.add(node.form);
        const name = node.getAttribute('aria-label') || node.textContent || node.value || node.getAttribute('alt') || 'Submit';
        return [{ name: name.replace(/\\s+/g, ' ').trim().slice(0, 80), top: Math.round(box.top + window.scrollY) }];
      });
    });
    test.skip(buttons.length === 0, 'no form\\'s submit button is shown on ${escapedPath}, so there is none to reach');
    for (const button of buttons.filter(({ top }) => top >= ${DESKTOP_FOLD_HEIGHT_PX})) {
      test.info().annotations.push({ type: 'finding', description: 'the submit button "' + button.name + '" on ${escapedPath} starts ' + button.top + ' px down, so it takes scrolling to reach at 1440 x ${DESKTOP_FOLD_HEIGHT_PX}' });
    }
  });`);
    }

    return tests;
}
