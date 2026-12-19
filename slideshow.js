// Toont de albums van de shortcode [foto_album link=...] als slideshow.
// window.fotoAlbumConfig ({ ajaxUrl, workerUrl }) komt uit short_code.php.
(() => {
  const DISPLAY_TIME = 2500; // ms per foto, vanaf het moment dat die geladen is
  const MAX_WIDTH = 800; // gelijk aan max-width in foto_album.css

  // haalt de foto's op; ophalen en parsen gebeurt in de worker
  function fetchAlbum({ link, token }) {
    const { ajaxUrl, workerUrl } = window.fotoAlbumConfig;
    return new Promise((resolve, reject) => {
      const worker = new Worker(workerUrl);
      worker.onmessage = ({ data }) => {
        worker.terminate();
        resolve(data);
      };
      worker.onerror = (e) => {
        worker.terminate();
        reject(e);
      };
      worker.postMessage({ link, token, ajaxUrl });
    });
  }

  function createFigure(url, index, total) {
    const img = document.createElement("img");
    img.alt = `Foto ${index + 1} van ${total}`;
    img.referrerPolicy = "no-referrer"; // met referer weigert Google soms foto's (429)
    img.dataset.src = url; // pas laden als de foto aan de beurt is
    const figure = document.createElement("figure");
    figure.setAttribute("aria-hidden", "true");
    figure.append(img);
    return figure;
  }

  function createButton(className, label, text, onClick) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = className;
    button.setAttribute("aria-label", label);
    button.textContent = text;
    button.addEventListener("click", onClick);
    return button;
  }

  // start het laden (één keer) en wacht tot de foto er is
  function loadImage(img) {
    img.loaded ??= new Promise((resolve, reject) => {
      img.addEventListener("load", resolve, { once: true });
      img.addEventListener("error", reject, { once: true });
      img.src = img.dataset.src;
    });
    return img.loaded;
  }

  // zet de omschrijving over de foto; lukt dat niet, dan blijft het bij de foto
  async function addCaption(figure, { link, token }, foto) {
    try {
      const params = new URLSearchParams({
        action: "foto_album_omschrijving",
        link,
        token,
        foto,
      });
      const response = await fetch(`${window.fotoAlbumConfig.ajaxUrl}?${params}`);
      const { success, data } = await response.json();
      if (!success || !data) return;
      const caption = document.createElement("figcaption");
      caption.textContent = data;
      figure.append(caption);
    } catch (e) {
      console.error(e);
    }
  }

  // onShow(index): wordt één keer per foto aangeroepen, als die aan de beurt is
  function startSlideshow(el, urls, onShow) {
    const figures = urls.map((url, i) => createFigure(url, i, urls.length));
    const seen = new Set();
    // Bezoekers kunnen in hun systeem instellen dat ze minder beweging willen, bv. omdat ze
    // er misselijk van worden. Dan loopt de slideshow niet vanzelf; de knoppen werken wel.
    const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
    let target = 0; // de foto die getoond wordt of nu laadt
    let loading = false;
    let timer;

    // redenen om niet automatisch door te gaan
    const paused = { hover: false, focus: false, offscreen: true };

    function schedule() {
      clearTimeout(timer);
      if (
        figures.length > 1 &&
        !loading &&
        !document.hidden &&
        !reducedMotion.matches &&
        !Object.values(paused).includes(true)
      ) {
        timer = setTimeout(() => show(target + 1, 1), DISPLAY_TIME);
      }
    }

    function setPaused(reason, value) {
      paused[reason] = value;
      schedule();
    }

    // step: richting om verder te zoeken als een foto niet laadt
    async function show(index, step, attempts = figures.length) {
      clearTimeout(timer);
      const current = (index + figures.length) % figures.length;
      target = current;
      loading = true;
      if (!seen.has(current)) {
        seen.add(current);
        onShow(figures[current], current);
      }
      let ok = true;
      try {
        await loadImage(figures[current].firstChild);
      } catch {
        ok = false;
      }
      if (target !== current) return; // intussen is er een andere foto gekozen
      if (!ok && attempts > 1) return show(current + step, step, attempts - 1);

      loading = false;
      if (!ok) return; // geen enkele foto laadt
      figures.forEach((figure, i) => {
        figure.classList.toggle("foto-album__actief", i === current);
        figure.setAttribute("aria-hidden", String(i !== current));
      });
      schedule();
    }

    const previous = () => show(target - 1, -1);
    const next = () => show(target + 1, 1);

    el.replaceChildren(...figures);

    if (figures.length > 1) {
      el.append(
        createButton("foto-album__vorige", "Vorige foto", "«", previous),
        createButton("foto-album__volgende", "Volgende foto", "»", next)
      );
      el.addEventListener("keydown", (e) => {
        if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
        e.preventDefault();
        e.key === "ArrowLeft" ? previous() : next();
      });

      // alleen de muis: na een tik op een touchscreen moet hij doorlopen
      el.addEventListener("pointerenter", (e) => {
        if (e.pointerType === "mouse") setPaused("hover", true);
      });
      el.addEventListener("pointerleave", () => setPaused("hover", false));
      el.addEventListener("focusin", (e) =>
        setPaused("focus", e.target.matches(":focus-visible"))
      );
      el.addEventListener("focusout", () => setPaused("focus", false));
      document.addEventListener("visibilitychange", schedule);
      reducedMotion.addEventListener("change", schedule);

      new IntersectionObserver((entries) =>
        setPaused("offscreen", !entries.at(-1).isIntersecting)
      ).observe(el);
    }

    show(0, 1);
  }

  function showMessage(el, text) {
    const p = document.createElement("p");
    p.className = "foto-album__melding";
    p.textContent = text;
    el.replaceChildren(p);
  }

  async function loadAlbum(el) {
    try {
      const width = Math.floor(Math.min(MAX_WIDTH, el.clientWidth));
      const height = Math.floor((width * 2) / 3);
      const album = await fetchAlbum(el.dataset);
      const { photos, title } = album;
      if (title) el.setAttribute("aria-label", `Fotoalbum ${title}`);
      if (photos.length) {
        startSlideshow(
          el,
          photos.map(({ url }) => `${url}=w${width}-h${height}`),
          (figure, i) => {
            if ("omschrijving" in el.dataset && photos[i].id) {
              addCaption(figure, album, photos[i].id);
            }
          }
        );
      } else {
        showMessage(el, "Er zijn geen foto's gevonden");
      }
    } catch (e) {
      console.error(e);
      showMessage(el, "Er is een fout opgetreden bij het laden van de foto's");
    }
  }

  function init() {
    // een album pas ophalen als het bijna in beeld is
    const observer = new IntersectionObserver(
      (entries) => {
        for (const { isIntersecting, target } of entries) {
          if (!isIntersecting) continue;
          observer.unobserve(target);
          loadAlbum(target);
        }
      },
      { rootMargin: "300px" }
    );
    document
      .querySelectorAll(".foto-album[data-link]")
      .forEach((el) => observer.observe(el));
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
