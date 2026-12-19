<?php
// alleen registreren; de shortcode laadt ze op pagina's waar een album staat
add_action('wp_enqueue_scripts', function () {
    $url = plugin_dir_url(__FILE__);
    wp_register_style('foto_album', $url . 'foto_album.css', [], FOTO_ALBUM_VERSION);
    wp_register_script('foto_album', $url . 'slideshow.js', [], FOTO_ALBUM_VERSION, true);

    // relatief, zodat ze altijd bij het domein van de pagina horen (nodig voor de worker)
    $config = [
        'ajaxUrl'   => admin_url('admin-ajax.php', 'relative'),
        'workerUrl' => wp_make_link_relative($url . 'parseAlbum.js') . '?ver=' . FOTO_ALBUM_VERSION,
    ];
    wp_add_inline_script('foto_album', 'window.fotoAlbumConfig = ' . wp_json_encode($config, JSON_HEX_TAG) . ';', 'before');
});

// [foto_album link=https://photos.app.goo.gl/...]
function foto_album_shortcode($atts) {
    $args = shortcode_atts(['link' => ''], $atts);
    $link = html_entity_decode($args['link'], ENT_QUOTES); // de editor maakt van & soms &amp;

    wp_enqueue_style('foto_album');
    wp_enqueue_script('foto_album');

    return '<div class="foto-album" role="group" aria-label="Fotoalbum"'
        . ' data-link="' . esc_attr($link) . '"'
        . ' data-token="' . esc_attr(foto_album_token($link)) . '">'
        . '<i class="foto-album__spinner fas fa-spinner fa-spin" style="font-size: 4em; margin:1em;" aria-hidden="true"></i>'
        . '<p class="foto-album__status" role="status"></p>' // schermlezers lezen voor wat slideshow.js hierin zet
        . '</div>';
}

// Bewijst dat een link van deze site komt. Zonder token halen de openbare endpoints niets op.
function foto_album_token($link) {
    return wp_hash('foto_album|' . $link);
}

// alleen links naar gedeelde Google Photos albums zijn toegestaan
function foto_album_is_allowed_link($link) {
    $parts = wp_parse_url($link);
    $host = strtolower($parts['host'] ?? '');

    return is_array($parts)
        && strtolower($parts['scheme'] ?? '') === 'https'
        && (in_array($host, ['photos.app.goo.gl', 'photos.google.com'], true)
            // oude deellinks; de rest van goo.gl kan overal naartoe verwijzen
            || ($host === 'goo.gl' && preg_match('~^/photos/[\w-]+$~D', $parts['path'] ?? '')))
        && !isset($parts['port'])
        && !isset($parts['user']);
}

// haalt een pagina van Google Photos op: ['url' => adres na redirects, 'body' => html], of null
function foto_album_fetch($url) {
    $response = wp_safe_remote_get($url);
    if (is_wp_error($response) || wp_remote_retrieve_response_code($response) !== 200) {
        return null;
    }

    // ook na redirects moeten we nog bij Google Photos zijn
    $final = $response['http_response']->get_response_object()->url;
    if (!foto_album_is_allowed_link($final)) {
        return null;
    }

    return ['url' => $final, 'body' => wp_remote_retrieve_body($response)];
}

// Knipt het blok met de gegevens (ds:1) uit een pagina van Google Photos: zo'n 18 kB van de
// 1,2 MB. Is dat blok er niet, dan de hele pagina.
function foto_album_data($html) {
    $start = strpos($html, "key: 'ds:1'");
    $end = $start === false ? false : strpos($html, '</script>', $start);
    return $end === false ? $html : substr($html, $start, $end - $start);
}

function foto_album_param($name) {
    return isset($_GET[$name]) && is_string($_GET[$name]) ? wp_unslash($_GET[$name]) : '';
}

// de link uit het verzoek; stopt als die niet van deze site of niet van Google Photos is
function foto_album_requested_link() {
    $link = foto_album_param('link');
    if (!hash_equals(foto_album_token($link), foto_album_param('token')) || !foto_album_is_allowed_link($link)) {
        wp_send_json_error('Ongeldige link', 400);
    }
    return $link;
}

// Geeft de gegevens van een gedeeld album ongeparsed door. Het parsen gebeurt bewust in de browser
// (parseAlbum.js): op de server raakte die overbelast bij veel albums tegelijk.
// Als platte tekst, zodat de browser de pagina nooit als html op ons domein uitvoert.
function foto_album_ajax() {
    $page = foto_album_fetch(foto_album_requested_link());
    if (!$page) {
        wp_send_json_error('Album kon niet worden opgehaald', 502);
    }

    $data = foto_album_data($page['body']);
    if (strpos($data, 'googleusercontent.com') === false) {
        $data = $page['body']; // de foto's staan niet (meer) in dat blok
    }

    header('Content-Type: text/plain; charset=utf-8');
    header('X-Content-Type-Options: nosniff');
    // het volledige adres van het album, nodig om omschrijvingen op te vragen
    header('X-Album-Link: ' . $page['url']);
    header('X-Album-Token: ' . foto_album_token($page['url']));
    echo $data;
    wp_die();
}

add_action('wp_ajax_foto_album', 'foto_album_ajax');
add_action('wp_ajax_nopriv_foto_album', 'foto_album_ajax');

// Geeft de omschrijving van één foto. Die staat niet op de albumpagina, alleen op de pagina
// van de foto zelf. Daarom één keer ophalen en een maand bewaren; wie is ingelogd
// krijgt hem altijd vers, en ververst daarmee ook de cache voor bezoekers.
// Het album zelf staat bewust niet in de cache: de foto-adressen daarin verlopen.
function foto_album_omschrijving_ajax() {
    $link = foto_album_requested_link();
    $foto = foto_album_param('foto');
    if (!preg_match('~^[\w-]{10,100}$~D', $foto) || !preg_match('~^(https://photos\.google\.com/share/[\w-]+)(\?.*)?$~D', $link, $album)) {
        wp_send_json_error('Ongeldige foto', 400);
    }

    $key = 'foto_album_' . md5($foto);
    $tekst = get_transient($key);
    if ($tekst === false || is_user_logged_in()) {
        $page = foto_album_fetch($album[1] . '/photo/' . $foto . ($album[2] ?? ''));
        if (!$page) {
            wp_send_json_error('Omschrijving kon niet worden opgehaald', 502);
        }
        $tekst = foto_album_parse_omschrijving($page['body']);
        // niet gevonden: waarschijnlijk is de pagina van Google veranderd; niet bij elke bezoeker opnieuw proberen
        set_transient($key, $tekst ?? '', $tekst === null ? HOUR_IN_SECONDS : MONTH_IN_SECONDS);
    }

    wp_send_json_success((string) $tekst);
}

add_action('wp_ajax_foto_album_omschrijving', 'foto_album_omschrijving_ajax');
add_action('wp_ajax_nopriv_foto_album_omschrijving', 'foto_album_omschrijving_ajax');

// de omschrijving is veld 11 in de gegevens van de fotopagina; null als dat veld er niet is
function foto_album_parse_omschrijving($html) {
    if (!preg_match('~\{"11":("(?:[^"\\\\]|\\\\.)*+")~', foto_album_data($html), $match)) {
        return null;
    }
    $tekst = json_decode($match[1]);
    return is_string($tekst) ? trim($tekst) : null;
}
