#!/usr/bin/env bash
# Maakt dist/foto_album-<versie>.zip om in WordPress te installeren (Plugins →
# Nieuwe plugin → Plugin uploaden). In de zip staat de map foto_album/ met alleen
# de plugin (zie .gitattributes). Alleen wat gecommit is: git archive van HEAD.
set -euo pipefail
cd "$(dirname "$0")/.."

if [ -n "$(git status --porcelain)" ]; then
  echo "Let op: niet-gecommitte wijzigingen; de zip bevat HEAD." >&2
fi

# de versie uit HEAD, want die komt in de zip
main=$(git show HEAD:foto_album.php)
version=$(sed -n "s/^define('FOTO_ALBUM_VERSION', *'\([^']*\)');/\1/p" <<<"$main")
header=$(sed -n 's/^ \* Version: *\(.*\)$/\1/p' <<<"$main")
if [ -z "$version" ] || [ "$version" != "$header" ]; then
  echo "FOTO_ALBUM_VERSION ($version) en Version: in de kop ($header) van foto_album.php moeten gelijk zijn" >&2
  exit 1
fi
# in CI: de tag (v1.2) moet bij de versie passen
if [ -n "${RELEASE_TAG:-}" ] && [ "$RELEASE_TAG" != "v$version" ]; then
  echo "Tag $RELEASE_TAG past niet bij versie $version in foto_album.php" >&2
  exit 1
fi

mkdir -p dist
zip="dist/foto_album-$version.zip"
git archive --format=zip --prefix=foto_album/ -o "$zip" HEAD
echo "$zip"
