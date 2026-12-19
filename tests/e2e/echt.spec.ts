import { test, expect } from "@playwright/test";

/**
 * Met een echt album van Google Photos: werkt het ophalen nog, of heeft Google
 * de pagina veranderd? Draait alleen met een link:
 *   ALBUM=https://photos.app.goo.gl/... pnpm test:echt
 */
test.skip(!process.env.ALBUM, "geef een link mee: ALBUM=https://photos.app.goo.gl/... pnpm test:echt");
test.use({ contextOptions: { reducedMotion: "reduce" } });

test("alle foto's laden, en de omschrijvingen zijn op te halen", async ({ page }) => {
  test.setTimeout(180_000);
  const answers: Promise<{ status: number; text: string }>[] = [];
  page.on("requestfinished", (request) => {
    if (!request.url().includes("foto_album_omschrijving")) return;
    answers.push(request.response().then(async (response) => ({ status: response!.status(), text: (await response!.json()).data })));
  });

  await page.goto("/foto-echt/");
  const figures = page.locator(".foto-album figure");
  await expect(figures.first()).toHaveClass("foto-album__actief", { timeout: 30_000 });
  const total = await figures.count();
  for (let i = 1; i < total; i++) {
    await page.getByRole("button", { name: "Volgende foto" }).click();
    await expect(figures.nth(i)).toHaveClass("foto-album__actief", { timeout: 15_000 });
  }

  await expect.poll(() => answers.length, { timeout: 60_000 }).toBe(total);
  const results = await Promise.all(answers);
  expect(results.filter(({ status }) => status !== 200)).toEqual([]);
  const texts = results.filter(({ text }) => text).length;
  await expect(page.locator(".foto-album figcaption")).toHaveCount(texts);
  console.log(`${total} foto's, ${texts} met omschrijving`);
});
