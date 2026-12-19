<?php
/**
 * Alleen in de testomgeving (wp-env): nep-Google Photos. Onderschept
 * wp_remote_get, zodat de tests niet van Google afhangen. Echte albums gaan
 * gewoon door naar Google. Albums op https://photos.app.goo.gl/<naam>:
 *
 * - a, b, c             vijf foto's; foto 3 is de omslag en staat er dus twee keer in
 * - een                 één foto
 * - leeg                geen foto's
 * - zonder-blok         de gegevens staan niet in een ds:1-blok
 * - blok-zonder-fotos   er is een ds:1-blok, maar de foto's staan erbuiten
 * - doorgestuurd        een redirect naar een andere site
 *
 * Omschrijvingen: foto 1 heeft html, foto 2 is leeg, foto 3 heeft geen
 * omschrijvingsveld, foto 4 "Tekst 4", foto 5 elke keer een andere tekst.
 */
function nep_google_response($body, $url = 'https://photos.google.com/share/nep-album?key=k') {
  $object = new class { public $url; };
  $object->url = $url;
  $http = new class($object) {
    private $object;
    function __construct($object) { $this->object = $object; }
    function get_response_object() { return $this->object; }
  };
  return ['headers' => [], 'body' => $body, 'response' => ['code' => 200, 'message' => 'OK'], 'cookies' => [], 'filename' => null, 'http_response' => $http];
}

function nep_google_blok($data) {
  return "<script>AF_initDataCallback({key: 'ds:1', data:$data, sideChannel: {}});</script>";
}

function nep_google_foto($nummer) {
  $teksten = [1 => 'Eerste "quote" <img src=x onerror=window.XSS=1> é', 2 => '', 4 => 'Tekst 4', 5 => uniqid('Tekst ')];
  return nep_google_blok(isset($teksten[$nummer]) ? '[[1,{"15":1}],{"11":' . wp_json_encode($teksten[$nummer]) . ',"13":"x"}]' : '[[1]]');
}

function nep_google_album($naam) {
  $foto = function ($i) use ($naam) { return "[\"https://lh3.googleusercontent.com/pw/$naam-$i\",1600,1067,null]"; };
  $fotos = [];
  foreach (range(1, $naam === 'een' ? 1 : 5) as $i) {
    $fotos[] = "[\"nep-foto-id-$i\"," . $foto($i) . ']';
  }
  $omslag = $naam === 'een' ? '[]' : $foto(3);
  $data = $naam === 'leeg' ? '[]' : '[null,[' . implode(',', $fotos) . "],\"\",[\"nep-album\",\"Album $naam \",$omslag]]";
  $rest = '<html>REST VAN DE PAGINA<script>window.XSS=1</script>';

  switch ($naam) {
    case 'zonder-blok': return nep_google_response($rest . $data);
    case 'blok-zonder-fotos': return nep_google_response($rest . $data . nep_google_blok('[]'));
    case 'doorgestuurd': return nep_google_response($rest . nep_google_blok($data), 'https://evil.example/');
    default: return nep_google_response($rest . nep_google_blok($data));
  }
}

add_filter('pre_http_request', function ($preempt, $args, $url) {
  if (preg_match('~^https://photos\.google\.com/share/nep-album/photo/nep-foto-id-(\d)\?key=k$~', $url, $match)) {
    return nep_google_response(nep_google_foto((int) $match[1]));
  }
  if (preg_match('~^https://(?:photos\.app\.goo\.gl|photos\.google\.com/share|goo\.gl/photos)/(a|b|c|een|leeg|zonder-blok|blok-zonder-fotos|doorgestuurd)(?:\?|$)~', $url, $match)) {
    return nep_google_album($match[1]);
  }
  return $preempt;
}, 10, 3);
