// Haalt een gedeeld album op en zoekt de foto's erin. Antwoord:
// { photos: [{ url, id }], title, link, token }; link en token zijn voor de omschrijvingen.

// de titel van het album, of undefined als die niet te vinden is
function parseTitle(contents) {
  try {
    const block = contents.slice(contents.indexOf("key: 'ds:1'"));
    const data = JSON.parse(block.match(/data:([^]*?), sideChannel: /)[1]);
    return data[3][1].trim();
  } catch {
    return undefined;
  }
}

onmessage = async ({ data: { link, token, ajaxUrl } }) => {
  let retries = 5;
  while (retries--) {
    try {
      const params = new URLSearchParams({ action: "foto_album", link, token });
      const response = await fetch(`${ajaxUrl}?${params}`);
      // een geweigerde link wordt niet alsnog geldig, dus niet opnieuw proberen
      if (response.status === 400) break;
      if (!response.ok) throw new Error(`status ${response.status}`);
      const contents = await response.text();

      const urls = new Set(); // de omslagfoto staat er twee keer in
      for (const match of contents.matchAll(/"(http[^"]+)",[0-9^,]+,[0-9^,]+/gi)) {
        urls.add(match[1]);
      }
      if (!urls.size) throw new Error("No urls found");

      // per foto staat er: ["<id>",["<url>",breedte,hoogte,...
      const ids = new Map();
      for (const match of contents.matchAll(/\["([\w-]+)",\["(http[^"]+)",\d+,\d+/g)) {
        ids.set(match[2], match[1]);
      }

      postMessage({
        photos: [...urls].map((url) => ({ url, id: ids.get(url) })),
        title: parseTitle(contents),
        link: response.headers.get("X-Album-Link"),
        token: response.headers.get("X-Album-Token"),
      });
      return;
    } catch (e) {
      console.log(`retrying ${link}...(${retries} retries left)`);
      await new Promise((r) => setTimeout(r, 500));
    }
  }
  postMessage({ photos: [] });
};
