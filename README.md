# Foto-album

WordPress-plugin die gedeelde albums van Google Photos als slideshow op een
pagina zet.

```
[foto_album link=https://photos.app.goo.gl/...]
```

Heeft een foto in Google Photos een omschrijving, dan staat die over de foto. Een
omschrijving blijft een maand in de cache. Heb je er een gewijzigd? Bekijk de
foto dan één keer op de site terwijl je bent ingelogd: daarna zien bezoekers de
nieuwe tekst ook. Andere wijzigingen in een album zijn meteen te zien.

Leeg na een update van de plugin de paginacache, als de site die heeft.

## Testen

Vereisten: pnpm en Docker. WordPress draait in Docker met wp-env, op
http://localhost:8891 (admin / password).

```sh
pnpm install
pnpm exec playwright install chromium    # alleen de eerste keer
pnpm test                                # start WordPress en draait de browsertests
pnpm env:stop                            # WordPress weer stoppen
```

Google Photos is in de tests nep (`tests/e2e/mu-plugin/nep-google.php`). De
plugin leest de pagina's van Google, en die kunnen veranderen. Controleer dat met
een echt album, het liefst een met omschrijvingen:

```sh
ALBUM=https://photos.app.goo.gl/... pnpm test:echt
```

## Nieuwe versie

Verhoog de versie in `foto_album.php` (`Version:` en `FOTO_ALBUM_VERSION`,
gelijk), commit en push, en push een tag met dat nummer:

```sh
git tag v1.3 && git push origin v1.3
```

GitHub Actions maakt dan een release met de zip. Zelf een zip maken uit de
laatste commit: `pnpm plugin-zip`.
