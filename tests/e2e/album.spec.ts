import { test, expect, type Locator, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

/**
 * De albums in een echte browser, op de pagina's van global-setup.ts. De
 * foto's zelf worden hier nagemaakt; met gates houdt een test een foto tegen.
 * De klok is van Playwright: runFor() spoelt door in plaats van te wachten.
 */

const RUIM = 10_000; // ms, ruim langer dan een foto in beeld blijft

interface Options {
  /** foto's die pas laden als de promise klaar is, bv. { "a-2": promise } */
  gates?: Record<string, Promise<void>>;
  /** foto's die niet laden */
  broken?: string[];
}

async function open(page: Page, slug: string, { gates = {}, broken = [] }: Options = {}) {
  const ajax: URL[] = [];
  const photos: string[] = [];
  const referers: string[] = [];
  const errors: string[] = [];
  // alleen fouten uit de plugin: andere scripts op de pagina kunnen niet tegen de nagemaakte klok
  page.on("pageerror", (error) => {
    if (error.stack?.includes("/plugins/foto_album/")) errors.push(error.message);
  });
  page.on("request", (request) => {
    if (request.url().includes("admin-ajax.php")) ajax.push(new URL(request.url()));
  });
  await page.route("https://lh3.googleusercontent.com/**", async (route) => {
    const [, name, width, height] = route.request().url().match(/\/pw\/(.+)=w(\d+)-h(\d+)$/)!;
    photos.push(name);
    const { referer } = route.request().headers();
    if (referer) referers.push(referer);
    await gates[name];
    if (broken.includes(name)) return route.abort();
    await route.fulfill({
      contentType: "image/svg+xml",
      body: `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="100%" height="100%" fill="teal"/></svg>`,
    });
  });
  await page.clock.install();
  await page.goto(`/foto-${slug}/`);
  return { ajax, photos, referers, errors, descriptions: () => ajax.filter((url) => url.searchParams.get("action") === "foto_album_omschrijving") };
}

const album = (page: Page, index = 0) => page.locator(".foto-album").nth(index);

/** foto `number` (vanaf 1) is in beeld, en geen andere */
async function expectPhoto(slides: Locator, number: number) {
  await expect(slides.locator("figure").nth(number - 1)).toHaveClass("foto-album__actief");
  await expect(slides.locator(".foto-album__actief")).toHaveCount(1);
}

function gate() {
  let release!: () => void;
  const promise = new Promise<void>((resolve) => (release = resolve));
  return { promise, release };
}

test.describe("laden", () => {
  test("haalt eerst het album in beeld op, en daarna vast de eerste foto van de andere", async ({ page }) => {
    const { ajax, photos, referers, errors } = await open(page, "albums");
    for (const index of [0, 1, 2]) await expectPhoto(album(page, index), 1); // zonder te scrollen

    const links = ajax.filter((url) => url.searchParams.get("action") === "foto_album").map((url) => url.searchParams.get("link"));
    expect(links[0]).toBe("https://photos.app.goo.gl/a");
    expect(links.slice(1).sort()).toEqual(["https://photos.app.goo.gl/b", "https://photos.google.com/share/c?key=1&x=2"]);
    expect(photos[0]).toBe("a-1");
    expect([...photos].sort()).toEqual(["a-1", "b-1", "c-1"]);
    expect(referers).toEqual([]); // met referer weigert Google soms foto's
    expect(errors).toEqual([]);
    await expect(album(page).locator("figure")).toHaveCount(5); // de omslagfoto niet dubbel
  });

  test("een album waar de bezoeker naartoe scrolt, wacht niet op de rest", async ({ page }) => {
    const slow = gate();
    await open(page, "albums", { gates: { "a-1": slow.promise } });
    await expect(album(page)).toBeVisible();
    await album(page, 2).scrollIntoViewIfNeeded();
    await expectPhoto(album(page, 2), 1);
    await expect(album(page, 1).locator("figure")).toHaveCount(0); // b wacht nog op a
    slow.release();
    await expectPhoto(album(page, 1), 1);
  });

  test("een oude link (goo.gl/photos) werkt ook", async ({ page }) => {
    await open(page, "oude-link");
    await expectPhoto(album(page), 1);
    await expect(album(page).locator("figure")).toHaveCount(5);
  });

  test("de verhouding is 3:2", async ({ page }) => {
    await open(page, "albums");
    const box = (await album(page).boundingBox())!;
    expect(box.width / box.height).toBeCloseTo(1.5, 1);
  });

  test("een pagina zonder album laadt geen css of script", async ({ page }) => {
    await open(page, "zonder-album");
    expect(await page.content()).not.toMatch(/slideshow\.js|foto_album\.css|fotoAlbumConfig/);
  });

  test("één foto: geen knoppen", async ({ page }) => {
    await open(page, "een");
    await expectPhoto(album(page), 1);
    await expect(album(page).getByRole("button")).toHaveCount(0);
  });

  for (const slug of ["leeg", "geweigerd", "doorgestuurd"]) {
    test(`melding als er geen foto's zijn (${slug})`, async ({ page }) => {
      await open(page, slug);
      await expect(album(page)).toHaveText("Er zijn geen foto's gevonden", { timeout: 15_000 });
    });
  }
});

test.describe("slideshow", () => {
  test("loopt vanzelf door", async ({ page }) => {
    await open(page, "albums");
    await expectPhoto(album(page), 1);
    await page.clock.runFor(2600);
    await expectPhoto(album(page), 2);
  });

  test("wacht op een trage foto", async ({ page }) => {
    const slow = gate();
    const { photos } = await open(page, "albums", { gates: { "a-2": slow.promise } });
    await expectPhoto(album(page), 1);
    await page.clock.runFor(RUIM);
    await expect.poll(() => photos.filter((name) => name.startsWith("a-"))).toEqual(["a-1", "a-2"]);
    await expectPhoto(album(page), 1);

    slow.release();
    await expectPhoto(album(page), 2);
  });

  test("een trage foto springt niet terug als er al een andere gekozen is", async ({ page }) => {
    const slow = gate();
    await open(page, "albums", { gates: { "a-2": slow.promise } });
    await expectPhoto(album(page), 1);
    const next = album(page).getByRole("button", { name: "Volgende foto" });
    await next.click();
    await next.click();
    await expectPhoto(album(page), 3);

    slow.release();
    await expect.poll(() => album(page).locator("img").nth(1).evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
    await expectPhoto(album(page), 3);
  });

  test("slaat foto's over die niet laden, vooruit en achteruit", async ({ page }) => {
    await open(page, "albums", { broken: ["a-2", "a-3"] });
    await expectPhoto(album(page), 1);
    await album(page).getByRole("button", { name: "Volgende foto" }).click();
    await expectPhoto(album(page), 4);
    await album(page).getByRole("button", { name: "Vorige foto" }).click();
    await expectPhoto(album(page), 1);
  });

  test("pijltjestoetsen, en stilstaan bij toetsenbordfocus", async ({ page }) => {
    await open(page, "albums");
    await expectPhoto(album(page), 1);
    await page.keyboard.press("Tab"); // toetsenbord in gebruik: focus is zichtbaar
    await album(page).getByRole("button", { name: "Volgende foto" }).focus();
    await page.keyboard.press("ArrowRight");
    await expectPhoto(album(page), 2);
    await page.keyboard.press("ArrowLeft");
    await page.keyboard.press("ArrowLeft");
    await expectPhoto(album(page), 5);
    await page.clock.runFor(RUIM);
    await expectPhoto(album(page), 5);
  });

  test("staat stil onder de muis", async ({ page }) => {
    await open(page, "albums");
    await expectPhoto(album(page), 1);
    await album(page).hover();
    await page.clock.runFor(RUIM);
    await expectPhoto(album(page), 1);
    await page.mouse.move(0, 0);
    await page.clock.runFor(2600);
    await expectPhoto(album(page), 2);
  });

  test("staat stil buiten beeld", async ({ page }) => {
    const { photos } = await open(page, "albums");
    await expectPhoto(album(page), 1);
    await album(page, 2).scrollIntoViewIfNeeded();
    await expectPhoto(album(page, 2), 1);
    // c is al vooruit geladen, dus wacht tot de browser heeft gemeld dat a uit beeld is
    await album(page).evaluate(
      (el) =>
        new Promise<void>((resolve) => {
          new IntersectionObserver((entries) => {
            if (!entries.at(-1)!.isIntersecting) resolve();
          }).observe(el);
        }),
    );
    const before = photos.filter((name) => name.startsWith("a-"));
    await page.clock.runFor(RUIM);
    await expectPhoto(album(page, 2), 2); // deze loopt wel
    expect(photos.filter((name) => name.startsWith("a-"))).toEqual(before);
  });

  test("staat stil als de bezoeker minder beweging wil", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await open(page, "albums");
    await expectPhoto(album(page), 1);
    await page.clock.runFor(RUIM);
    await expectPhoto(album(page), 1);
  });

  test.describe("op een telefoon", () => {
    test.use({ viewport: { width: 375, height: 700 }, hasTouch: true, isMobile: true });

    test("loopt door na een tik, en past op het scherm", async ({ page }) => {
      await open(page, "albums");
      await expectPhoto(album(page), 1);
      await album(page).getByRole("button", { name: "Volgende foto" }).tap();
      await expectPhoto(album(page), 2);
      await page.clock.runFor(2600);
      await expectPhoto(album(page), 3);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    });
  });
});

test.describe("toegankelijkheid", () => {
  const button = (page: Page, name: string) => album(page).getByRole("button", { name });
  const status = (page: Page) => album(page).getByRole("status");

  test("pauzeknop met de muis", async ({ page }) => {
    await open(page, "albums");
    await expectPhoto(album(page), 1);
    await expect(button(page, "Pauzeren")).toBeVisible();
    await album(page).hover(); // staat stil, en dat is te zien
    await button(page, "Afspelen").click(); // loopt meteen, met de muis er nog op
    await expect(button(page, "Pauzeren")).toBeVisible();
    await page.clock.runFor(2600);
    await expectPhoto(album(page), 2);

    await button(page, "Pauzeren").click(); // blijft stilstaan, ook zonder muis
    await page.mouse.move(0, 0);
    await expect(button(page, "Afspelen")).toBeVisible();
    await page.clock.runFor(RUIM);
    await expectPhoto(album(page), 2);
  });

  test("na het weghalen van de muis is de pauzeknop terug", async ({ page }) => {
    await open(page, "albums");
    await expectPhoto(album(page), 1);
    await album(page).hover();
    await expect(button(page, "Afspelen")).toBeVisible();
    await page.mouse.move(0, 0);
    await expect(button(page, "Pauzeren")).toBeVisible();
  });

  test("pauzeknop met het toetsenbord", async ({ page }) => {
    await open(page, "albums");
    await expectPhoto(album(page), 1);
    await page.keyboard.press("Tab"); // toetsenbord in gebruik: focus is zichtbaar
    await button(page, "Pauzeren").focus();
    await expect(button(page, "Afspelen")).toBeVisible();
    await page.keyboard.press("Enter");
    await page.clock.runFor(2600);
    await expectPhoto(album(page), 2);
    await page.keyboard.press("Enter");
    await expect(button(page, "Afspelen")).toBeVisible();
    await page.clock.runFor(RUIM);
    await expectPhoto(album(page), 2);
  });

  test("bij minder beweging op pauze, maar wel af te spelen", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await open(page, "albums");
    await expectPhoto(album(page), 1);
    await button(page, "Afspelen").click();
    await page.clock.runFor(2600);
    await expectPhoto(album(page), 2);
  });

  test("een schermlezer hoort de foto bij zelf bladeren, niet bij automatisch doorlopen", async ({ page }) => {
    await open(page, "omschrijving");
    await expectPhoto(album(page), 1);
    await expect(status(page)).toHaveText("");
    await button(page, "Vorige foto").click();
    await button(page, "Vorige foto").click();
    await expect(status(page)).toHaveText("Foto 4 van 5: Tekst 4");
    await button(page, "Vorige foto").click();
    await expect(status(page)).toHaveText("Foto 3 van 5"); // geen omschrijving
    await page.mouse.move(0, 0);
    await page.clock.runFor(2600);
    await expectPhoto(album(page), 4);
    await expect(status(page)).toHaveText("");
  });

  test("een album heet naar de titel bij Google", async ({ page }) => {
    await open(page, "albums");
    await expect(page.getByRole("group", { name: "Fotoalbum Album a", exact: true })).toBeVisible();
  });

  test("knoppen zijn groot genoeg om te tikken", async ({ page }) => {
    await open(page, "albums");
    await expectPhoto(album(page), 1);
    for (const name of ["Pauzeren", "Vorige foto", "Volgende foto"]) {
      const box = (await button(page, name).boundingBox())!;
      expect(Math.min(box.width, box.height), name).toBeGreaterThanOrEqual(44);
    }
  });

  for (const slug of ["omschrijving", "leeg"]) {
    test(`axe vindt geen problemen (${slug})`, async ({ page }) => {
      await page.emulateMedia({ reducedMotion: "reduce" }); // zonder overgang, dus meteen de eindkleuren
      await open(page, slug);
      if (slug === "leeg") await expect(status(page)).toHaveText("Er zijn geen foto's gevonden", { timeout: 15_000 });
      else await expect(album(page).locator("figcaption")).toBeVisible();
      const { violations } = await new AxeBuilder({ page }).include(".foto-album").analyze();
      expect(violations).toEqual([]);
    });
  }
});

test.describe("omschrijvingen", () => {
  test.use({ contextOptions: { reducedMotion: "reduce" } });

  test("over de foto, als platte tekst, en pas als de foto aan de beurt is", async ({ page }) => {
    const { descriptions } = await open(page, "omschrijving");
    const caption = (number: number) => album(page).locator("figure").nth(number - 1).locator("figcaption");
    await expect(caption(1)).toHaveText('Eerste "quote" <img src=x onerror=window.XSS=1> é');
    expect(descriptions()).toHaveLength(1);

    const next = album(page).getByRole("button", { name: "Volgende foto" });
    for (const number of [2, 3, 4]) {
      await next.click();
      await expectPhoto(album(page), number);
    }
    await expect(caption(4)).toHaveText("Tekst 4");
    await expect(caption(2)).toHaveCount(0); // leeg
    await expect(caption(3)).toHaveCount(0); // veld ontbreekt

    await album(page).getByRole("button", { name: "Vorige foto" }).click();
    await expectPhoto(album(page), 3);
    expect(descriptions()).toHaveLength(4); // niet nog een keer opgevraagd
    expect(await page.evaluate(() => "XSS" in window)).toBe(false);
  });
});

test.describe("server", () => {
  /** een geldig verzoek uit de pagina, met aanpassingen */
  async function status(page: Page, url: URL, changes: Record<string, string | null>) {
    const changed = new URL(url);
    for (const [name, value] of Object.entries(changes)) {
      value === null ? changed.searchParams.delete(name) : changed.searchParams.set(name, value);
    }
    return (await page.request.get(changed.href)).status();
  }

  test("een album alleen met een token van deze site", async ({ page }) => {
    const { ajax } = await open(page, "albums");
    await expectPhoto(album(page), 1);
    expect(await status(page, ajax[0], {})).toBe(200);
    expect(await status(page, ajax[0], { token: null })).toBe(400);
    expect(await status(page, ajax[0], { token: "x" })).toBe(400);
    expect(await status(page, ajax[0], { link: "https://photos.app.goo.gl/b" })).toBe(400);
  });

  // deze links hebben wel een geldig token: ze staan in een shortcode
  for (const [slug, expected] of [["geweigerd", 400], ["andere-goo-gl", 400], ["doorgestuurd", 502]] as const) {
    test(`haalt niets op buiten Google Photos (${slug})`, async ({ page }) => {
      const { ajax } = await open(page, slug);
      await expect.poll(() => ajax.length).toBeGreaterThan(0);
      const response = await page.request.get(ajax[0].href);
      expect(response.status()).toBe(expected);
      expect(await response.text()).not.toContain("googleusercontent");
    });
  }

  test("een omschrijving alleen met een geldig token en een geldige foto, en uit de cache", async ({ page }) => {
    const { descriptions } = await open(page, "omschrijving");
    await expect.poll(() => descriptions().length).toBe(1);
    const url = descriptions()[0];
    expect(await status(page, url, {})).toBe(200);
    expect(await status(page, url, { token: null })).toBe(400);
    expect(await status(page, url, { link: "https://photos.google.com/share/ander" })).toBe(400);
    expect(await status(page, url, { foto: "../../../x" })).toBe(400);

    // nep-Google geeft voor foto 5 steeds een andere tekst
    url.searchParams.set("foto", "nep-foto-id-5");
    const first = await (await page.request.get(url.href)).json();
    expect(first.data).toMatch(/^Tekst /);
    expect(await (await page.request.get(url.href)).json()).toEqual(first);
  });

  test("wie is ingelogd krijgt de omschrijving vers, en bezoekers daarna ook", async ({ page, browser }) => {
    const { descriptions } = await open(page, "omschrijving");
    await expect.poll(() => descriptions().length).toBeGreaterThan(0);
    const url = descriptions()[0];
    url.searchParams.set("foto", "nep-foto-id-5"); // steeds een andere tekst
    const get = async (request: typeof page.request) => (await (await request.get(url.href)).json()).data;
    const first = await get(page.request);

    const admin = await browser.newContext();
    await admin.request.get("/wp-login.php"); // voor het testcookie
    await admin.request.post("/wp-login.php", { form: { log: "admin", pwd: "password", testcookie: "1" } });
    const fresh = await get(admin.request);
    expect(fresh).toMatch(/^Tekst /);
    expect(fresh).not.toBe(first);
    expect(await get(page.request)).toBe(fresh);
    await admin.close();
  });

  test("geeft alleen het gegevensblok door, als platte tekst", async ({ page }) => {
    const { ajax } = await open(page, "albums");
    await expectPhoto(album(page), 1);
    const response = await page.request.get(ajax[0].href);
    expect(response.headers()["content-type"]).toContain("text/plain");
    expect(response.headers()["x-content-type-options"]).toBe("nosniff");
    expect(await response.text()).not.toContain("REST VAN DE PAGINA");
  });

  for (const slug of ["zonder-blok", "blok-zonder-fotos"]) {
    test(`geeft anders de hele pagina door (${slug})`, async ({ page }) => {
      await open(page, slug);
      await expectPhoto(album(page), 1);
      await expect(album(page).locator("figure")).toHaveCount(5);
    });
  }

  test("een script in de shortcode wordt niet uitgevoerd", async ({ page }) => {
    await open(page, "xss");
    await expect(album(page)).toHaveText("Er zijn geen foto's gevonden");
    expect(await page.evaluate(() => "XSS" in window)).toBe(false);
  });
});
