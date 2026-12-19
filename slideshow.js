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

  // zet de omschrijving over de foto en geeft hem terug; lukt dat niet, dan blijft het bij de foto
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
      return data;
    } catch (e) {
      console.error(e);
    }
  }

  // onShow(figure, index): wordt één keer per foto aangeroepen, als die aan de beurt is,
  // en geeft de omschrijving terug (of een promise daarvan)
  function startSlideshow(el, figures, onShow) {
    const captions = []; // per foto die aan de beurt is geweest: promise van de omschrijving
    const status = el.querySelector(".foto-album__status");
    // Bezoekers kunnen in hun systeem instellen dat ze minder beweging willen, bv. omdat ze
    // er misselijk van worden. Dan begint de slideshow op pauze.
    const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
    let target = 0; // de foto die getoond wordt of nu laadt
    let loading = false;
    let timer;

    // redenen om niet automatisch door te gaan
    const paused = {
      user: reducedMotion.matches, // de pauzeknop
      hover: false,
      focus: false,
      offscreen: true,
    };

    function schedule() {
      clearTimeout(timer);
      if (
        figures.length > 1 &&
        !loading &&
        !document.hidden &&
        !Object.values(paused).includes(true)
      ) {
        timer = setTimeout(() => show(target + 1, 1), DISPLAY_TIME);
      }
    }

    // stilgezet door de bezoeker: met de knop, de muis of het toetsenbord
    const isStopped = () => paused.user || paused.hover || paused.focus;

    function setPaused(changes) {
      Object.assign(paused, changes);
      // de knop toont wat een klik doet
      pauseButton.setAttribute("aria-label", isStopped() ? "Afspelen" : "Pauzeren");
      pauseButton.classList.toggle("foto-album__pauze--aan", isStopped());
      schedule();
    }

    // afspelen begint meteen, ook al staat de muis of de focus nog op de knop
    const pauseButton = createButton("foto-album__pauze", "", "", () =>
      setPaused(
        isStopped()
          ? { user: false, hover: false, focus: false }
          : { user: true }
      )
    );

    // voor schermlezers: welke foto er nu staat
    async function announce(current) {
      const caption = await captions[current];
      if (target !== current) return;
      const position = `Foto ${current + 1} van ${figures.length}`;
      status.textContent = caption ? `${position}: ${caption}` : position;
    }

    // step: richting om verder te zoeken als een foto niet laadt
    // manual: de bezoeker bladert zelf; alleen dan krijgt een schermlezer het te horen
    async function show(index, step, manual = false, attempts = figures.length) {
      clearTimeout(timer);
      const current = (index + figures.length) % figures.length;
      target = current;
      loading = true;
      captions[current] ??= Promise.resolve(onShow(figures[current], current));
      let ok = true;
      try {
        await loadImage(figures[current].firstChild);
      } catch {
        ok = false;
      }
      if (target !== current) return; // intussen is er een andere foto gekozen
      if (!ok && attempts > 1) return show(current + step, step, manual, attempts - 1);

      loading = false;
      if (!ok) return; // geen enkele foto laadt
      figures.forEach((figure, i) => {
        figure.classList.toggle("foto-album__actief", i === current);
        figure.setAttribute("aria-hidden", String(i !== current));
      });
      if (manual) announce(current);
      else status.textContent = "";
      schedule();
    }

    const previous = () => show(target - 1, -1, true);
    const next = () => show(target + 1, 1, true);

    el.querySelector(".foto-album__spinner").remove();
    el.prepend(...figures);

    if (figures.length > 1) {
      el.append(
        pauseButton,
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
        if (e.pointerType === "mouse") setPaused({ hover: true });
      });
      el.addEventListener("pointerleave", () => setPaused({ hover: false }));
      el.addEventListener("focusin", (e) =>
        setPaused({ focus: e.target.matches(":focus-visible") })
      );
      el.addEventListener("focusout", () => setPaused({ focus: false }));
      document.addEventListener("visibilitychange", schedule);
      reducedMotion.addEventListener("change", () => setPaused({ user: reducedMotion.matches }));

      new IntersectionObserver((entries) =>
        setPaused({ offscreen: !entries.at(-1).isIntersecting })
      ).observe(el);
    }

    setPaused({});
    show(0, 1);
  }

  // een melding in plaats van foto's, zichtbaar en voor schermlezers
  function showMessage(el, text) {
    el.querySelector(".foto-album__spinner")?.remove();
    const status = el.querySelector(".foto-album__status");
    status.classList.add("foto-album__status--zichtbaar");
    status.textContent = text;
  }

  function createFigures(el, photos) {
    const width = Math.floor(Math.min(MAX_WIDTH, el.clientWidth));
    const height = Math.floor((width * 2) / 3);
    return photos.map(({ url }, i) =>
      createFigure(`${url}=w${width}-h${height}`, i, photos.length)
    );
  }

  // klaar als de eerste foto geladen is
  async function loadAlbum(el) {
    try {
      const album = await fetchAlbum(el.dataset);
      const figures = createFigures(el, album.photos);
      if (album.title) el.setAttribute("aria-label", `Fotoalbum ${album.title}`);
      if (figures.length) {
        startSlideshow(el, figures, (figure, i) => {
          const { id } = album.photos[i];
          if (id) return addCaption(figure, album, id);
        });
        await loadImage(figures[0].firstChild).catch(() => {}); // startSlideshow slaat kapotte foto's over
      } else {
        showMessage(el, "Er zijn geen foto's gevonden");
      }
    } catch (e) {
      console.error(e);
      showMessage(el, "Er is een fout opgetreden bij het laden van de foto's");
    }
  }

  // Roept load(el) aan zodra een album (bijna) in beeld komt.
  // Klaar als de albums die meteen al in beeld zijn, geladen zijn.
  function loadVisible(albums, load) {
    return new Promise((resolve) => {
      const observer = new IntersectionObserver(
        (entries) => {
          const visible = entries.filter((entry) => entry.isIntersecting);
          const loading = visible.map(({ target }) => {
            observer.unobserve(target);
            return load(target);
          });
          // de eerste keer meldt de browser alle albums; daarna doet resolve niets meer
          resolve(Promise.all(loading));
        },
        { rootMargin: "300px" }
      );
      albums.forEach((el) => observer.observe(el));
    });
  }

  // Eerst de albums in beeld, daarna vast de rest, zodat die klaar zijn als de bezoeker er komt.
  async function init() {
    const waiting = new Set(document.querySelectorAll(".foto-album[data-link]"));

    async function load(el) {
      if (waiting.delete(el)) await loadAlbum(el);
    }

    async function loadRest() {
      for (const el of waiting) await load(el);
    }

    await loadVisible(waiting, (el) => {
      if (waiting.has(el)) {
        el.querySelector(".foto-album__status").textContent = "Foto's laden";
      }
      return load(el);
    });
    // twee tegelijk, om de server niet te overbelasten
    loadRest();
    loadRest();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
