import { execFileSync } from "node:child_process";

const ruimte = '<div style="height:2500px">ruimte</div>';
const album = (naam: string, optie = "") => `[foto_album link=https://photos.app.goo.gl/${naam} ${optie}]`;

/** De testpagina's. Wat een nep-album bevat, staat in mu-plugin/nep-google.php. */
const PAGES: Record<string, string> = {
  albums: [album("a"), album("b"), '[foto_album link="https://photos.google.com/share/c?key=1&x=2"]'].join(ruimte),
  omschrijving: album("a"),
  een: album("een", "omschrijving"), // de optie uit 1.3 wordt genegeerd
  leeg: album("leeg"),
  "zonder-blok": album("zonder-blok"),
  "blok-zonder-fotos": album("blok-zonder-fotos"),
  doorgestuurd: album("doorgestuurd"),
  "oude-link": "[foto_album link=https://goo.gl/photos/a]",
  "andere-goo-gl": "[foto_album link=https://goo.gl/a]",
  geweigerd: "[foto_album link=https://evil.example/x]",
  xss: `[foto_album link='x"><script>window.XSS=1</script>']`,
  "zonder-album": "Geen album",
};

/** wp-cli in de testomgeving */
function wp(...args: string[]): string {
  return execFileSync("scripts/tests-cli.sh", ["wp", ...args], { encoding: "utf8" });
}

export default function globalSetup() {
  const pages = { ...PAGES };
  // een echt album, alleen voor echt.spec.ts
  if (process.env.ALBUM) pages.echt = `[foto_album link=${process.env.ALBUM}]`;

  wp("theme", "activate", "twentytwentyfive");
  wp("plugin", "activate", "foto_album");
  wp("rewrite", "structure", "/%postname%/");
  wp("transient", "delete", "--all");
  const existing = new Map<string, string>(
    JSON.parse(wp("post", "list", "--post_type=page", "--fields=ID,post_name", "--format=json")).map(
      (page: { ID: number; post_name: string }) => [page.post_name, String(page.ID)],
    ),
  );
  for (const [slug, content] of Object.entries(pages)) {
    const name = `foto-${slug}`;
    const id = existing.get(name);
    if (id) {
      wp("post", "update", id, `--post_content=${content}`);
    } else {
      wp("post", "create", "--post_type=page", "--post_status=publish", `--post_title=${name}`, `--post_name=${name}`, `--post_content=${content}`);
    }
  }
}
