import { expect, test, type Page } from "@playwright/test";

// Layout guard: on phone widths no visible text may touch the screen edge,
// the page may not scroll sideways, and the Focus rows share one left edge.

const MIN_GAP = 14;

async function textEdges(page: Page) {
  return page.evaluate(() => {
    const vw = document.documentElement.clientWidth;
    const found: { text: string; left: number; right: number; cls: string }[] =
      [];
    const walker = document.createTreeWalker(
      document.body,
      NodeFilter.SHOW_TEXT,
    );
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const text = (n.textContent ?? "").trim();
      const el = n.parentElement;
      if (!text || !el) continue;
      const style = getComputedStyle(el);
      if (
        style.visibility === "hidden" ||
        style.display === "none" ||
        el.closest(".sr-only, .visually-hidden, .stage-label, [inert]")
      )
        continue;
      const range = document.createRange();
      range.selectNodeContents(n);
      const box = range.getBoundingClientRect();
      // Skip clipped screen-reader text and text scrolled away on purpose.
      if (box.width <= 1 || box.height <= 1 || box.right < 0 || box.left > vw)
        continue;
      found.push({
        text: text.slice(0, 40),
        left: Math.round(box.left),
        right: Math.round(vw - box.right),
        cls: el.className,
      });
    }
    return found;
  });
}

async function expectClean(page: Page, label: string) {
  const bad = (await textEdges(page)).filter(
    (e) => e.left < MIN_GAP || e.right < MIN_GAP,
  );
  expect(bad, `${label}: text too close to the screen edge`).toEqual([]);
  const overflow = await page.evaluate(
    () =>
      document.documentElement.scrollWidth -
      document.documentElement.clientWidth,
  );
  expect(overflow, `${label}: horizontal overflow`).toBeLessThanOrEqual(0);
}

for (const width of [360, 390, 430]) {
  test(`phone ${width}px: text keeps its distance from the edge, Focus rows share a left edge`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.goto("/#/plan");
    await expectClean(page, "plan");
    await page.getByRole("button", { name: "Add a step" }).click();
    const editor = page.getByRole("form", { name: "New activity" });
    await editor.getByLabel("Name").fill("Write intro");
    await editor.getByLabel("Minutes").fill("2");
    await expectClean(page, "plan editor");
    await editor.getByRole("button", { name: "Add step" }).click();
    await page.getByRole("button", { name: "Start session" }).click();
    await expect(page.getByRole("timer").first()).toBeVisible();
    await expectClean(page, "focus");

    // The notice, the session line and the activity title start at the same x.
    const lefts = await page.evaluate(() => {
      const x = (sel: string) => {
        const el = document.querySelector(sel);
        if (!el) return NaN;
        const range = document.createRange();
        range.selectNodeContents(el);
        return Math.round(range.getBoundingClientRect().left);
      };
      return [x(".fv-note"), x(".fv-ctx .lab"), x(".stage-layer .title")];
    });
    expect(
      new Set(lefts).size,
      `Focus left edges differ: ${lefts.join(", ")}`,
    ).toBe(1);

    await page.getByRole("button", { name: "Pause" }).click();
    await expectClean(page, "paused");
    await page.getByRole("button", { name: "Menu" }).click();
    await expectClean(page, "menu");
    await page.keyboard.press("Escape");
    for (const route of ["history", "settings", "account"]) {
      await page.goto(`/#/${route}`);
      await expectClean(page, route);
    }
  });
}

for (const width of [360, 390, 430]) {
  test(`dashboard ${width}px: title block, button and list share one left edge`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 664 });
    await page.goto("/#/");
    await expect(
      page.getByRole("heading", { name: "Start in seconds" }),
    ).toBeVisible();
    const lefts = await page.evaluate(() => {
      const x = (el: Element | null) =>
        el ? Math.round(el.getBoundingClientRect().left) : NaN;
      const text = (el: Element | null) => {
        if (!el) return NaN;
        const range = document.createRange();
        range.selectNodeContents(el);
        return Math.round(range.getBoundingClientRect().left);
      };
      return [
        text(document.querySelector(".dash .lab")),
        text(document.querySelector(".dash h1")),
        x(document.querySelector(".dash .btn-hero")),
        text(
          [...document.querySelectorAll("h1,h2,h3,h4")].find(
            (h) => h.textContent.trim() === "Start in seconds",
          ) ?? null,
        ),
      ];
    });
    expect(
      new Set(lefts).size,
      `Dashboard left edges differ: ${lefts.join(", ")}`,
    ).toBe(1);
  });
}

// On a short phone (Safari with its bars showing) the main controls must not sit under the floating navigation.
for (const width of [360, 390, 430]) {
  test(`phone ${width}x664: main session controls are not under the bottom navigation`, async ({
    page,
  }) => {
    await page.clock.install();
    await page.setViewportSize({ width, height: 664 });
    await page.goto("/#/plan");
    for (const name of ["Write", "Edit"]) {
      await page.getByRole("button", { name: "Add a step" }).click();
      const editor = page.getByRole("form", { name: "New activity" });
      await editor.getByLabel("Name").fill(name);
      await editor.getByLabel("Minutes").fill("0");
      await editor.getByLabel("Seconds").fill("10");
      await editor.getByRole("button", { name: "Add step" }).click();
    }
    await page.getByRole("button", { name: "Manual" }).click();
    await page.getByRole("button", { name: "Start session" }).click();
    await expect(page.getByRole("timer").first()).toBeVisible();

    const covered = (names: string[]) =>
      page.evaluate((labels) => {
        const nav = document.querySelector(".tabs")?.getBoundingClientRect();
        if (!nav) return ["no navigation"];
        return labels.filter((label) => {
          const el = [...document.querySelectorAll("button")].find(
            (b) =>
              b.textContent.trim() === label ||
              b.getAttribute("aria-label") === label,
          );
          if (!el) return true;
          return el.getBoundingClientRect().bottom > nav.top;
        });
      }, names);

    expect(
      await covered(["Pause", "Skip"]),
      "Focus controls under the navigation",
    ).toEqual([]);
    await page.clock.runFor(12_000);
    await expect(
      page.getByRole("button", { name: "Start next" }),
    ).toBeVisible();
    expect(
      await covered(["Back", "Start next"]),
      "Hand-off buttons under the navigation",
    ).toEqual([]);
  });
}

async function addPlanStep(
  page: Page,
  name: string,
  minutes: string,
  kind: "Focus" | "Break",
) {
  await page.getByRole("button", { name: "Add a step" }).click();
  const editor = page.getByRole("form", { name: "New activity" });
  await editor.getByLabel("Name").fill(name);
  await editor.getByRole("button", { name: kind }).click();
  await editor.getByLabel("Minutes").fill(minutes);
  await editor.getByRole("button", { name: "Add step" }).click();
}

for (const width of [360, 390, 430]) {
  test(`plan ${width}px: totals row shares the left edge of the session name; session tape never shows cut-off text`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.goto("/#/plan");
    await addPlanStep(page, "Write intro", "50", "Focus");
    await addPlanStep(page, "Pause", "5", "Break");
    await addPlanStep(page, "Edit", "2", "Focus");
    await addPlanStep(page, "Short", "1", "Break");
    const lefts = await page.evaluate(() => {
      const text = (sel: string) => {
        const el = document.querySelector(sel);
        if (!el) return NaN;
        const range = document.createRange();
        range.selectNodeContents(el);
        return Math.round(range.getBoundingClientRect().left);
      };
      return [text(".plan-head .lab"), text(".plan-totals .pt-v")];
    });
    expect(
      new Set(lefts).size,
      `Plan left edges differ: ${lefts.join(", ")}`,
    ).toBe(1);

    await page.getByRole("button", { name: "Manual" }).click();
    await page.getByRole("button", { name: "Start session" }).click();
    await expect(page.getByRole("timer").first()).toBeVisible();
    const cut = await page.evaluate(() =>
      [
        ...document.querySelectorAll(
          ".tape-mid .tb-name, .tape-mid .tb-dur, .tape-mid .tb-word",
        ),
      ]
        .filter(
          (el) =>
            getComputedStyle(el).display !== "none" &&
            el.scrollWidth > el.clientWidth,
        )
        .map((el) => el.textContent),
    );
    expect(cut, "tape text is cut off").toEqual([]);
  });
}

test("mini tapes keep the full outline on every block, the last one too", async ({
  page,
}) => {
  await page.goto("/#/plan");
  const editor = page.getByRole("form", { name: "New activity" });
  for (const [name, minutes] of [
    ["A", "5"],
    ["B", "10"],
  ] as const) {
    await page.getByRole("button", { name: "Add a step" }).click();
    await editor.getByLabel("Name").fill(name);
    await editor.getByLabel("Minutes").fill(minutes);
    await editor.getByRole("button", { name: "Add step" }).click();
  }
  await page.getByRole("button", { name: "Save as sequence" }).first().click();
  const dialog = page.getByRole("dialog");
  if ((await dialog.count()) > 0) {
    await dialog.getByRole("textbox").first().fill("Seq");
    await dialog.getByRole("button", { name: /save/i }).last().click();
  }
  await page.goto("/#/");
  await expect(page.locator(".mini-tape .tb").nth(1)).toBeVisible();
  // The list rules for rows (no border on the last row) must not leak into the tape's own blocks.
  const widths = await page.evaluate(() =>
    [...document.querySelectorAll(".mini-tape .tb")].map((el) => {
      const style = getComputedStyle(el);
      return [
        style.borderTopWidth,
        style.borderBottomWidth,
        style.paddingTop,
        style.paddingBottom,
      ];
    }),
  );
  expect(widths.length).toBeGreaterThan(1);
  for (const [top, bottom, padTop, padBottom] of widths) {
    expect(bottom).toBe(top);
    expect(padBottom).toBe(padTop);
  }
});
