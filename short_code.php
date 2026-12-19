<?php
add_action('wp_enqueue_scripts', function () {
    wp_enqueue_style('foto_album', plugin_dir_url(__FILE__)  . 'foto_album.css', [], FOTO_ALBUM_VERSION);
    wp_enqueue_script('foto_album', plugin_dir_url(__FILE__)  . 'slideshow.js', ['jquery'], FOTO_ALBUM_VERSION);
});


// album_id om unieke DOM id's te genereren zodat er meerdere albums op 1 pagina kunnen staan
$albumId = 1;

function foto_album_shortcode($atts) {

    $options['link'] = isset($options['link']) ? $options['link'] : "";
    $args = shortcode_atts(array(
        'link'                => $options['link'],
    ), $atts);

    $album = $args['link'];

    return displayAlbum($album);
}

function displayAlbum($album) {
    static $albumId = 0;
    ob_start(); ?>
<div class="bss-slides" id="foto_album_<?php echo ++$albumId ?>">
  <i class="fas fa-spinner fa-spin" style="font-size: 4em; margin:1em;"></i>
</div>
<script>
jQuery(document).ready(function($) {
  loadAlbum($, <?php echo wp_json_encode((string) $album, JSON_HEX_TAG | JSON_HEX_AMP) . ", 'foto_album_{$albumId}'" ?>);
});
</script>
<?php
    $html = ob_get_contents();
    ob_end_clean();

    return $html;
}

// alleen links naar gedeelde Google Photos albums zijn toegestaan
function foto_album_is_allowed_link($link) {
    $parts = wp_parse_url($link);

    return is_array($parts)
        && strtolower($parts['scheme'] ?? '') === 'https'
        && in_array(strtolower($parts['host'] ?? ''), ['photos.app.goo.gl', 'photos.google.com'], true)
        && !isset($parts['port'])
        && !isset($parts['user']);
}

// Geeft de html van een gedeeld album door. Het parsen gebeurt bewust in de browser
// (parseAlbum.js): op de server raakte die overbelast bij veel albums tegelijk.
// Dit endpoint is openbaar, dus: alleen Google Photos, en als platte tekst zodat de
// browser de pagina nooit als html op ons domein uitvoert.
function foto_album_ajax() {
    $link = isset($_GET['link']) && is_string($_GET['link']) ? wp_unslash($_GET['link']) : '';

    if (!foto_album_is_allowed_link($link)) {
        wp_send_json_error('Ongeldige link', 400);
    }

    $response = wp_safe_remote_get($link);
    if (is_wp_error($response) || wp_remote_retrieve_response_code($response) !== 200) {
        wp_send_json_error('Album kon niet worden opgehaald', 502);
    }

    // ook na redirects moeten we nog bij Google Photos zijn
    if (!foto_album_is_allowed_link($response['http_response']->get_response_object()->url)) {
        wp_send_json_error('Album kon niet worden opgehaald', 502);
    }

    header('Content-Type: text/plain; charset=utf-8');
    header('X-Content-Type-Options: nosniff');
    echo wp_remote_retrieve_body($response);
    wp_die();
}

add_action('wp_ajax_foto_album', 'foto_album_ajax');
add_action('wp_ajax_nopriv_foto_album', 'foto_album_ajax');
