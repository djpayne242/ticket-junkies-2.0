<?php if (!defined('ABSPATH')) exit;

/**
 * v2.0.89 — Native Elementor pages.
 *
 * Rebuilds the TicketJunkies content pages (About, Contact Us, Terms, Privacy Policy, Refund Policy, Blogs) from WordPress
 * blocks / raw HTML into native Elementor containers and widgets (Heading, Text Editor, Button, Image), and replaces the
 * code blocks on the home page ("Hosting an event?" link, Ticket Generator section) with native widgets. Every container
 * gets a clear name in Elementor's Navigator. The site header and footer switch to the Elementor header / footer templates.
 *
 * Safe: runs once (option tj_el_native_v1), keeps the original of every page it changes (_tj_el_native_backup) and can be
 * undone from TicketJunkies → Start here. The look comes from light CSS on class names, so anything set in Elementor's
 * sidebar (colours, fonts, spacing, backgrounds) overrides it.
 */
class TJ_ElNative {
  const OPT = 'tj_el_native_v1';
  const META = '_tj_el_native';
  const BACKUP = '_tj_el_native_backup';
  const PAGES = ['about', 'contact', 'terms', 'privacy', 'refund', 'blog', 'faq'];
  public static $report = [];
  /** Side margin on tablets / phones: the same as the page had before (40 px with the theme's page template, 20 px with Elementor Canvas). */
  public static $side = 40;

  public static function init() {
    add_action('admin_init', [__CLASS__, 'run_once'], 34);
    add_action('admin_init', [__CLASS__, 'widen_once'], 35);
    add_action('admin_init', [__CLASS__, 'seating_once'], 36);
    add_action('admin_post_tj_el_native', [__CLASS__, 'action']);
    add_action('wp_head', [__CLASS__, 'css'], 31);
    add_filter('body_class', [__CLASS__, 'body_class']);
  }

  // ------------------------------------------------------------------ element builders
  /** Links the banner gradient to the kit's Global Colors (Primary blue → Accent orange) when the kit has them, so changing a brand colour in Site Settings changes the banners too. */
  private static function brand_globals() {
    $kit = (int) get_option('elementor_active_kit');
    $k = $kit ? get_post_meta($kit, '_elementor_page_settings', true) : [];
    $ids = []; foreach ((array) ($k['system_colors'] ?? []) as $c) if (!empty($c['_id'])) $ids[$c['_id']] = strtoupper((string) ($c['color'] ?? ''));
    $g = [];
    if (($ids['primary'] ?? '') === '#376EB8') $g['background_color'] = 'globals/colors?id=primary';
    if (($ids['accent'] ?? '') === '#EB742A') $g['background_color_b'] = 'globals/colors?id=accent';
    return $g;
  }
  private static function eid() { return substr(md5(uniqid('', true) . wp_rand()), 0, 7); }
  /** Container. $title is the name shown in Elementor's Navigator. */
  public static function c($title, array $els, array $s = [], $inner = true) {
    $s = array_merge(['_title' => $title, 'flex_direction' => 'column'], $inner ? ['content_width' => 'full'] : [], $s);
    return ['id' => self::eid(), 'elType' => 'container', 'settings' => $s, 'elements' => $els, 'isInner' => $inner];
  }
  public static function w($type, array $s) { return ['id' => self::eid(), 'elType' => 'widget', 'widgetType' => $type, 'settings' => $s, 'elements' => []]; }
  private static function gap($n) { return ['unit' => 'px', 'size' => $n, 'column' => (string) $n, 'row' => (string) $n]; }
  private static function pad($t, $r = null, $b = null, $l = null) {
    return ['unit' => 'px', 'top' => (string) $t, 'right' => (string) ($r ?? $t), 'bottom' => (string) ($b ?? $t), 'left' => (string) ($l ?? ($r ?? $t)), 'isLinked' => false];
  }
  private static function heading($text, $tag, $cls, array $extra = []) { return self::w('heading', array_merge(['title' => $text, 'header_size' => $tag, '_css_classes' => $cls], $extra)); }
  private static function text($html, $cls = 'tj-el-text') { return self::w('text-editor', ['editor' => $html, '_css_classes' => $cls]); }
  private static function button($text, $url, $cls = 'tj-el-btn') {
    return self::w('button', ['text' => $text, 'link' => ['url' => $url, 'is_external' => '', 'nofollow' => ''], 'size' => 'md', '_css_classes' => $cls]);
  }
  /** Content width of the info pages: the same as the home page (the site's 1600 px Elementor width, 10 px at the sides). */
  const WIDE = 1600;
  const WIDE_SIDE = 10;
  /** A page section: full-width row with the content as wide as the home page's. */
  private static function section($title, array $els, $cls = '') {
    return self::c($title, $els, ['content_width' => 'boxed', 'boxed_width' => ['unit' => 'px', 'size' => self::WIDE, 'sizes' => []], 'flex_gap' => self::gap(0),
      'padding' => self::pad(0, self::WIDE_SIDE), 'padding_tablet' => self::pad(0, self::WIDE_SIDE), 'padding_mobile' => self::pad(0, self::WIDE_SIDE), 'css_classes' => trim('tj-el-page tj-el-sec ' . $cls)], false);
  }
  private static function cta_row(array $buttons) { return self::c('Buttons', $buttons, ['flex_direction' => 'row', 'flex_wrap' => 'wrap', 'flex_gap' => self::gap(12), 'padding' => self::pad(0), 'css_classes' => 'tj-el-cta']); }

  // ------------------------------------------------------------------ HTML pieces → widgets
  private static function inner_html(DOMNode $n) { $h = ''; foreach ($n->childNodes as $c) $h .= $n->ownerDocument->saveHTML($c); return trim($h); }
  private static function dom($html) {
    $d = new DOMDocument();
    libxml_use_internal_errors(true);
    $d->loadHTML('<?xml encoding="utf-8"?><div id="tjroot">' . $html . '</div>', LIBXML_HTML_NOIMPLIED | LIBXML_HTML_NODEFDTD);
    libxml_clear_errors();
    return $d;
  }
  private static function kids(DOMNode $n) { $o = []; foreach ($n->childNodes as $c) if ($c instanceof DOMElement) $o[] = $c; return $o; }
  private static function has_class(DOMElement $e, $c) { return in_array($c, preg_split('/\s+/', (string) $e->getAttribute('class')), true); }
  private static function buttons_of(DOMElement $cta) {
    $out = [];
    foreach ($cta->getElementsByTagName('a') as $a) $out[] = self::button(trim($a->textContent), $a->getAttribute('href'), 'tj-el-btn' . (self::has_class($a, 'ghost') ? ' tj-el-ghost' : ''));
    return $out;
  }
  /** One raw-HTML block of the original page → Elementor elements. Returns [elements, section name or '', ok]. */
  private static function html_block($html) {
    $d = self::dom($html);
    $root = $d->getElementById('tjroot');
    $out = []; $name = ''; $ok = true;
    foreach (self::kids($root) as $el) {
      if (self::has_class($el, 'tj-info-hero')) {
        $name = 'Hero Section';
        $k = [];
        foreach (self::kids($el) as $x) {
          if (self::has_class($x, 'tj-info-kicker')) $k[] = self::heading(trim($x->textContent), 'div', 'tj-el-kicker');
          elseif ($x->tagName === 'h1') $k[] = self::heading(self::inner_html($x), 'h1', 'tj-el-h1');
          elseif ($x->tagName === 'p') $k[] = self::text('<p>' . self::inner_html($x) . '</p>', self::has_class($x, 'tj-info-updated') ? 'tj-el-lead tj-el-updated' : 'tj-el-lead');
          elseif (self::has_class($x, 'tj-info-cta')) $k[] = self::cta_row(self::buttons_of($x));
          else { $k[] = self::w('html', ['html' => $d->saveHTML($x)]); $ok = false; }
        }
        $out[] = self::c('Hero', $k, ['flex_gap' => self::gap(0), 'padding' => self::pad(56), 'padding_tablet' => self::pad(40), 'padding_mobile' => self::pad(28),
          'background_background' => 'gradient', 'background_color' => '#376EB8', 'background_color_b' => '#EB742A', '__globals__' => self::brand_globals(), 'background_gradient_angle' => ['unit' => 'deg', 'size' => 120, 'sizes' => []],
          'border_radius' => ['unit' => 'px', 'top' => '22', 'right' => '22', 'bottom' => '22', 'left' => '22', 'isLinked' => true], 'css_classes' => 'tj-el-hero']);
      } elseif (self::has_class($el, 'tj-info-grid')) {
        $four = self::has_class($el, 'c4');
        $cards = [];
        foreach (self::kids($el) as $card) {
          $k = []; $title = '';
          foreach (self::kids($card) as $x) {
            if ($x->tagName === 'i') $k[] = self::heading(trim($x->textContent), 'div', 'tj-el-ico');
            elseif ($x->tagName === 'b' || $x->tagName === 'strong') { $title = trim($x->textContent); $k[] = self::heading(self::inner_html($x), 'div', 'tj-el-card-title'); }
            elseif ($x->tagName === 'span' || $x->tagName === 'p') $k[] = self::text('<p>' . self::inner_html($x) . '</p>', 'tj-el-text tj-el-card-text');
            elseif ($x->tagName === 'a') $k[] = self::button(trim($x->textContent), $x->getAttribute('href'), 'tj-el-link');
            else { $k[] = self::w('html', ['html' => $d->saveHTML($x)]); $ok = false; }
          }
          $cards[] = self::c('Card: ' . ($title !== '' ? $title : 'item'), $k, ['flex_gap' => self::gap(0), 'padding' => self::pad(20), 'css_classes' => 'tj-el-card']);
        }
        $out[] = self::c('Cards', $cards, ['container_type' => 'grid', 'grid_columns_grid' => ['unit' => 'fr', 'size' => $four ? 4 : 3, 'sizes' => []],
          'grid_columns_grid_tablet' => ['unit' => 'fr', 'size' => 2, 'sizes' => []], 'grid_columns_grid_mobile' => ['unit' => 'fr', 'size' => 1, 'sizes' => []],
          'grid_rows_grid' => ['unit' => 'custom', 'size' => 'auto', 'sizes' => []], 'grid_rows_grid_tablet' => ['unit' => 'custom', 'size' => 'auto', 'sizes' => []], 'grid_rows_grid_mobile' => ['unit' => 'custom', 'size' => 'auto', 'sizes' => []],
          'grid_gaps' => ['unit' => 'px', 'column' => '16', 'row' => '16', 'isLinked' => true], 'padding' => self::pad(0), 'css_classes' => 'tj-el-grid']);
      } elseif (self::has_class($el, 'tj-faq-list')) {
        $tabs = [];
        foreach (self::kids($el) as $q) {
          $sum = ''; $ans = '';
          foreach (self::kids($q) as $x) { if ($x->tagName === 'summary') $sum = trim($x->textContent); else $ans = self::inner_html($x); }
          if ($sum !== '') $tabs[] = ['_id' => self::eid(), 'tab_title' => $sum, 'tab_content' => $ans];
        }
        $out[] = self::w('toggle', ['tabs' => $tabs, '_css_classes' => 'tj-el-faq', 'faq_schema' => 'yes']);
      } elseif (self::has_class($el, 'tj-info-band')) {
        $name = $name ?: 'Call to Action';
        $k = [];
        foreach (self::kids($el) as $x) {
          if ($x->tagName === 'p') $k[] = self::text('<p>' . self::inner_html($x) . '</p>');
          elseif (self::has_class($x, 'tj-info-cta')) $k[] = self::cta_row(self::buttons_of($x));
          elseif (in_array($x->tagName, ['ul', 'ol'], true)) $k[] = self::text($d->saveHTML($x));
          else { $k[] = self::w('html', ['html' => $d->saveHTML($x)]); $ok = false; }
        }
        $out[] = self::c('Highlight box', $k, ['flex_gap' => self::gap(0), 'padding' => self::pad(18, 22), 'css_classes' => 'tj-el-band']);
      } elseif (self::has_class($el, 'tj-info-toc')) {
        $name = $name ?: 'On this page';
        $k = [];
        foreach (self::kids($el) as $x) {
          if ($x->tagName === 'strong' || $x->tagName === 'b') $k[] = self::heading(trim($x->textContent), 'div', 'tj-el-toc-title');
          else $k[] = self::text($d->saveHTML($x), 'tj-el-text tj-el-toc-list');
        }
        $out[] = self::c('On this page (links)', $k, ['flex_gap' => self::gap(0), 'padding' => self::pad(18, 22), 'css_classes' => 'tj-el-toc']);
      } elseif (in_array($el->tagName, ['p', 'ul', 'ol'], true)) {
        $out[] = self::text($d->saveHTML($el));
      } elseif (preg_match('/^h([1-6])$/', $el->tagName, $m)) {
        $out[] = self::heading(self::inner_html($el), $el->tagName, 'tj-el-h' . $m[1]);
      } else {
        $out[] = self::w('html', ['html' => $d->saveHTML($el)]);
        $ok = false;
      }
    }
    return [$out, $name, $ok];
  }

  // ------------------------------------------------------------------ a block page → Elementor data
  /** Converts the page's WordPress blocks. Returns [data, notes[]]. */
  public static function from_blocks($content, $title) {
    $blocks = parse_blocks($content);
    // the TicketJunkies pages wrap everything in one group: work on its inner blocks
    $flat = [];
    foreach ($blocks as $b) {
      if (!$b['blockName']) { if (trim($b['innerHTML']) !== '') $flat[] = ['blockName' => 'core/html', 'innerHTML' => $b['innerHTML'], 'attrs' => [], 'innerBlocks' => []]; continue; }
      if ($b['blockName'] === 'core/group') { foreach ($b['innerBlocks'] as $x) $flat[] = $x; continue; }
      $flat[] = $b;
    }
    $sections = []; $cur = []; $curName = ''; $notes = [];
    $flush = function () use (&$sections, &$cur, &$curName) {
      if ($cur && $curName === '') $curName = (($cur[0]['settings']['_title'] ?? '') === 'Cards') ? 'Featured Content' : 'Introduction';
      if ($cur) $sections[] = [$curName, $cur];
      $cur = []; $curName = '';
    };
    foreach ($flat as $b) {
      $n = $b['blockName'];
      if ($n === 'core/heading') {
        $level = (int) ($b['attrs']['level'] ?? 2);
        $txt = preg_replace('~^\s*<h[1-6][^>]*>|</h[1-6]>\s*$~', '', trim($b['innerHTML']));
        $plain = html_entity_decode(trim(wp_strip_all_tags($txt)), ENT_QUOTES, 'UTF-8');
        $s = ['_element_id' => (string) ($b['attrs']['anchor'] ?? '')];
        if ($level <= 2) { $flush(); $curName = $plain; }
        $cur[] = self::heading($txt, 'h' . $level, 'tj-el-h' . $level, $s);
      } elseif ($n === 'core/paragraph') {
        $cur[] = self::text(trim($b['innerHTML']));
      } elseif ($n === 'core/list') {
        $cur[] = self::text(trim(render_block($b)));
      } elseif ($n === 'core/html') {
        list($els, $name, $ok) = self::html_block($b['innerHTML']);
        if (!$ok) $notes[] = 'Part of "' . $title . '" kept as an HTML widget (unknown layout)';
        if ($name === 'Hero Section') { $flush(); $sections[] = ['Hero Section', $els]; continue; }
        if ($name === 'Call to Action' && $cur) { $flush(); $sections[] = ['Call to Action', $els]; continue; }
        if ($name === 'On this page') { $flush(); $sections[] = ['On this page', $els]; continue; }
        foreach ($els as $e) $cur[] = $e;
      } elseif ($n === 'core/shortcode') {
        $sc = trim($b['innerHTML']);
        if (preg_match('/^\[tj_contact\b/', $sc)) $cur[] = self::w('tj_contact_form', []);
        elseif (preg_match('/^\[tj_blog\b/', $sc)) {
          $flush();
          $sections[] = ['Hero Section', [self::c('Hero', [
            self::heading('The TicketJunkies Blog', 'div', 'tj-el-kicker'),
            self::heading('Stories, tips &amp; what\'s on', 'h1', 'tj-el-h1'),
            self::text('<p>Guides to buying and using your tickets, ideas for your next night out, and everything organizers need to sell out their events.</p>', 'tj-el-lead'),
          ], ['flex_gap' => self::gap(0), 'padding' => self::pad(56), 'padding_tablet' => self::pad(40), 'padding_mobile' => self::pad(28),
            'background_background' => 'gradient', 'background_color' => '#376EB8', 'background_color_b' => '#EB742A', '__globals__' => self::brand_globals(), 'background_gradient_angle' => ['unit' => 'deg', 'size' => 120, 'sizes' => []],
            'border_radius' => ['unit' => 'px', 'top' => '22', 'right' => '22', 'bottom' => '22', 'left' => '22', 'isLinked' => true], 'css_classes' => 'tj-el-hero'])]];
          $curName = 'Blog posts';
          $cur[] = self::w('tj_blog', ['show_hero' => '']);
        } else { $cur[] = self::w('shortcode', ['shortcode' => $sc]); $notes[] = 'Shortcode ' . $sc . ' on "' . $title . '" kept as a Shortcode widget'; }
      } elseif (in_array($n, ['core/image'], true)) {
        $id = (int) ($b['attrs']['id'] ?? 0);
        $src = preg_match('/src="([^"]+)"/', $b['innerHTML'], $m) ? $m[1] : '';
        $alt = preg_match('/alt="([^"]*)"/', $b['innerHTML'], $m) ? html_entity_decode($m[1]) : '';
        $cur[] = self::w('image', ['image' => ['url' => $src, 'id' => $id ?: '', 'alt' => $alt]]);
      } elseif (in_array($n, ['core/separator'], true)) {
        $cur[] = self::w('divider', []);
      } elseif (in_array($n, ['core/spacer'], true)) {
        $cur[] = self::w('spacer', []);
      } else {
        $cur[] = self::w('html', ['html' => render_block($b)]);
        $notes[] = 'Block ' . $n . ' on "' . $title . '" kept as an HTML widget';
      }
    }
    $flush();
    $data = [];
    $last = count($sections) - 1;
    foreach ($sections as $i => $sec) {
      $cls = ($i === 0 ? 'tj-el-first' : '') . ($i === $last ? ' tj-el-last' : '');
      $data[] = self::section($sec[0], $sec[1], $cls);
    }
    return [$data, $notes];
  }

  // ------------------------------------------------------------------ home page pieces
  private static function section_setting($kind, $k) {
    $s = class_exists('TJ_REST') && method_exists('TJ_REST', 'settings') ? TJ_REST::settings() : [];
    foreach ((array) ($s['pages'][$kind] ?? []) as $r) if (is_array($r) && ($r['k'] ?? '') === $k) return $r;
    return [];
  }
  /** The "Hosting an event? Become an organizer →" line in the hero, as native widgets (organizers see "+ Create an event"). */
  public static function hero_cta(array $s = []) {
    $text = trim((string) ($s['text'] ?? '')) ?: 'Hosting an event?';
    $link = trim((string) ($s['link'] ?? '')) ?: 'Become an organizer →';
    $org = ($s['hide_org'] ?? 'yes') === 'yes';
    $els = [
      self::text('<p>' . esc_html($text) . '</p>', 'tj-el-hero-cta-text tj-el-hide-org'),
      self::button($link, function_exists('tj_route_url') ? tj_route_url('#/register?role=organizer') : home_url('/'), 'tj-el-hero-cta-link tj-el-hide-org'),
    ];
    if ($org) $els[] = self::button('+ Create an event', function_exists('tj_route_url') ? tj_route_url('#/create') : home_url('/'), 'tj-el-btn tj-el-green tj-el-org-only');
    return self::c('Become an organizer', $els, ['flex_direction' => 'row', 'flex_wrap' => 'wrap', 'flex_align_items' => 'center', 'flex_gap' => self::gap(12), 'padding' => self::pad(0), 'css_classes' => 'tj-el-hero-cta']);
  }
  /** Ticket Generator section, as native widgets (two ticket pictures, wording, four points, button). */
  public static function ticketgen(array $o = []) {
    $sec = self::section_setting('home', 'ticketgen');
    $pick = function ($k, $d) use ($o) { return isset($o[$k]) && is_string($o[$k]) && trim($o[$k]) !== '' ? $o[$k] : $d; };
    $title = $pick('title', !empty($sec['title']) ? $sec['title'] : '🎟️ Ticket Generator');
    $text = $pick('text', !empty($sec['text']) ? $sec['text'] : 'Promoter, party-goer or just visiting? Order real, physical tickets, printed and designed your way. Every ticket gets its own unique QR code and is security protected, so copies get caught at the door. Scan them in seconds with the TicketJunkies Ticket Scanner.');
    $btn = $pick('button', !empty($sec['button']) ? $sec['button'] : '🖨️ Order printed tickets');
    $pts = [['🎨', 'Designed your way', 'Your flyer, colours and logo, or build it from scratch with the drag-and-drop Designer.'],
      ['🔳', 'A unique QR code on every ticket', 'No two tickets are the same, so every one can be checked.'],
      ['🛡️', 'Security protected', 'Each code scans once. Copies and fakes get caught at the door.'],
      ['📱', 'Scan with the TicketJunkies scanner', 'Check guests in from any phone with the free Ticket Scanner.']];
    if (!empty($o['points']) && is_array($o['points'])) {
      $p2 = []; foreach ($o['points'] as $p) if (!empty($p['t']) || !empty($p['d'])) $p2[] = [(string) ($p['i'] ?? ''), (string) ($p['t'] ?? ''), (string) ($p['d'] ?? '')];
      if ($p2) $pts = $p2;
    }
    $points = [];
    foreach ($pts as $p) {
      $points[] = self::c('Point: ' . $p[1], [
        self::heading(esc_html($p[0]), 'div', 'tj-el-tg-ico'),
        self::c('Point text', [self::heading(esc_html($p[1]), 'div', 'tj-el-tg-pt-title'), self::text('<p>' . esc_html($p[2]) . '</p>', 'tj-el-tg-pt-text')], ['flex_gap' => self::gap(2), 'padding' => self::pad(0), 'width' => ['unit' => '%', 'size' => 100, 'sizes' => []]]),
      ], ['flex_direction' => 'row', 'flex_wrap' => 'nowrap', 'flex_align_items' => 'flex-start', 'flex_gap' => self::gap(10), 'padding' => self::pad(0)]);
    }
    $href = $pick('link', function_exists('tj_route_url') ? tj_route_url('#/print') : home_url('/'));
    $copy = self::c('Ticket Generator text', [
      self::heading(esc_html($pick('kicker', 'Real tickets · Your design · Zero fakes')), 'div', 'tj-el-tg-kicker'),
      self::heading(esc_html($title), 'h2', 'tj-el-tg-h2'),
      self::text('<p>' . esc_html($text) . '</p>', 'tj-el-tg-lead'),
      self::c('Points', $points, ['container_type' => 'grid', 'grid_columns_grid' => ['unit' => 'fr', 'size' => 2, 'sizes' => []], 'grid_columns_grid_mobile' => ['unit' => 'fr', 'size' => 1, 'sizes' => []],
        'grid_rows_grid' => ['unit' => 'custom', 'size' => 'auto', 'sizes' => []], 'grid_rows_grid_mobile' => ['unit' => 'custom', 'size' => 'auto', 'sizes' => []],
        'grid_gaps' => ['unit' => 'px', 'column' => '18', 'row' => '12', 'isLinked' => false], 'padding' => self::pad(0), 'css_classes' => 'tj-el-tg-pts']),
      self::c('Button & note', [self::button($btn, $href, 'tj-el-btn tj-el-tg-btn'), self::text('<p>' . esc_html($pick('note', "Free to set up. You'll add your event first, then design and order your tickets.")) . '</p>', 'tj-el-tg-note')],
        ['flex_direction' => 'row', 'flex_wrap' => 'wrap', 'flex_align_items' => 'center', 'flex_gap' => self::gap(14), 'padding' => self::pad(0)]),
    ], ['flex_gap' => self::gap(0), 'padding' => self::pad(0), 'css_classes' => 'tj-el-tg-copy']);
    $img = function ($n, $cls) use ($o) {
      $url = !empty($o['img' . $n]) ? $o['img' . $n] : TJ_URL . 'assets/img/ticketgen/ticket-' . $n . '.jpg';
      return self::w('image', ['image' => ['url' => $url, 'id' => '', 'alt' => 'Example printed TicketJunkies ticket ' . $n], 'image_size' => 'full', '_css_classes' => $cls]);
    };
    $art = self::c('Ticket pictures', [$img(1, 'tj-el-tg-t tj-el-tg-t1'), $img(2, 'tj-el-tg-t tj-el-tg-t2'), self::heading(esc_html($pick('badge', '🔳 Unique QR on every ticket')), 'span', 'tj-el-tg-badge')],
      ['padding' => self::pad(0), 'css_classes' => 'tj-el-tg-art']);
    return self::c('Ticket Generator', [$copy, $art], ['flex_direction' => 'row', 'flex_direction_tablet' => 'column', 'flex_wrap' => 'nowrap', 'flex_align_items' => 'center',
      'flex_gap' => self::gap(40), 'padding' => self::pad(46), 'padding_tablet' => self::pad(30), 'padding_mobile' => self::pad(22), 'css_classes' => 'tj-el-tg', '_element_id' => 'ticket-generator']);
  }
  const SEAT_POINTS = [['🪑', 'Rows & sections', 'Straight, curved or round rows, grouped into areas like VIP Front, Middle and Back.'],
      ['🍾', 'Tables & booths', 'Tables with chairs around them and bottle-service booths, each with its own name.'],
      ['🏟️', 'Skyboxes & special areas', 'Draw any shape, give it its own ticket type and price, or hold seats back.'],
      ['📱', 'Guests pick their seat', 'They tap a section, it pops out, they choose. The seat is printed on their ticket.']];
  /** v2.0.101: "Sell seated events" section, as native widgets (seat map picture on the left, wording, four points, button), same look as the Ticket Generator. */
  public static function seating(array $o = []) {
    $sec = self::section_setting('home', 'seating');
    $pick = function ($k, $d) use ($o) { return isset($o[$k]) && is_string($o[$k]) && trim($o[$k]) !== '' ? $o[$k] : $d; };
    $title = $pick('title', !empty($sec['title']) ? $sec['title'] : '💺 Sell Seated Events');
    $text = $pick('text', !empty($sec['text']) ? $sec['text'] : 'Theatres, galas, comedy clubs, arenas and lounges: let every guest pick their exact seat. Build your seat map in minutes. Draw it yourself, or upload your venue\'s floor plan and fill it with seats.');
    $btn = $pick('button', !empty($sec['button']) ? $sec['button'] : '💺 Create a seated event');
    $points = [];
    foreach (self::SEAT_POINTS as $p) {
      $points[] = self::c('Point: ' . $p[1], [
        self::heading(esc_html($p[0]), 'div', 'tj-el-tg-ico'),
        self::c('Point text', [self::heading(esc_html($p[1]), 'div', 'tj-el-tg-pt-title'), self::text('<p>' . esc_html($p[2]) . '</p>', 'tj-el-tg-pt-text')], ['flex_gap' => self::gap(2), 'padding' => self::pad(0), 'width' => ['unit' => '%', 'size' => 100, 'sizes' => []]]),
      ], ['flex_direction' => 'row', 'flex_wrap' => 'nowrap', 'flex_align_items' => 'flex-start', 'flex_gap' => self::gap(10), 'padding' => self::pad(0)]);
    }
    $href = $pick('link', function_exists('tj_route_url') ? tj_route_url('#/create') : home_url('/'));
    $copy = self::c('Seated events text', [
      self::heading(esc_html($pick('kicker', 'Rows · Tables · Booths · Skyboxes')), 'div', 'tj-el-tg-kicker'),
      self::heading(esc_html($title), 'h2', 'tj-el-tg-h2'),
      self::text('<p>' . esc_html($text) . '</p>', 'tj-el-tg-lead'),
      self::c('Points', $points, ['container_type' => 'grid', 'grid_columns_grid' => ['unit' => 'fr', 'size' => 2, 'sizes' => []], 'grid_columns_grid_mobile' => ['unit' => 'fr', 'size' => 1, 'sizes' => []],
        'grid_rows_grid' => ['unit' => 'custom', 'size' => 'auto', 'sizes' => []], 'grid_rows_grid_mobile' => ['unit' => 'custom', 'size' => 'auto', 'sizes' => []],
        'grid_gaps' => ['unit' => 'px', 'column' => '18', 'row' => '12', 'isLinked' => false], 'padding' => self::pad(0), 'css_classes' => 'tj-el-tg-pts']),
      self::c('Button & note', [self::button($btn, $href, 'tj-el-btn tj-el-tg-btn'), self::text('<p>' . esc_html($pick('note', 'Free to set up. Choose Assigned seating in step 3 of Create Event.')) . '</p>', 'tj-el-tg-note')],
        ['flex_direction' => 'row', 'flex_wrap' => 'wrap', 'flex_align_items' => 'center', 'flex_gap' => self::gap(14), 'padding' => self::pad(0)]),
    ], ['flex_gap' => self::gap(0), 'padding' => self::pad(0), 'css_classes' => 'tj-el-tg-copy']);
    $url = !empty($o['img']) ? $o['img'] : TJ_URL . 'assets/img/seating/seat-map.jpg';
    $art = self::c('Seat map picture', [
      self::w('image', ['image' => ['url' => $url, 'id' => '', 'alt' => 'Example TicketJunkies seat map with VIP rows, tables, booths and a skybox'], 'image_size' => 'full', '_css_classes' => 'tj-el-seat-map']),
      self::heading(esc_html($pick('badge', '💺 Guests pick their exact seat')), 'span', 'tj-el-tg-badge tj-el-seat-badge'),
    ], ['padding' => self::pad(0), 'css_classes' => 'tj-el-tg-art tj-el-seat-art']);
    return self::c('Seated events', [$art, $copy], ['flex_direction' => 'row', 'flex_direction_tablet' => 'column', 'flex_wrap' => 'nowrap', 'flex_align_items' => 'center',
      'flex_gap' => self::gap(40), 'padding' => self::pad(46), 'padding_tablet' => self::pad(30), 'padding_mobile' => self::pad(22), 'css_classes' => 'tj-el-tg tj-el-seat', '_element_id' => 'seated-events']);
  }
  /** Once (v2.0.101): puts the Seated events section right under the Ticket Generator on the home page. The page before is kept in _tj_before_seating. */
  public static function seating_once() {
    if (get_option('tj_home_seating_v1') || !current_user_can('manage_options')) return;
    $pg = get_option('tj_pages', []);
    $ids = array_unique(array_filter([(int) get_option('page_on_front'), is_array($pg) ? (int) ($pg['home'] ?? 0) : 0]));
    $r = [];
    foreach ($ids as $id) $r[$id] = self::add_seating($id);
    update_option('tj_home_seating_v1', $r ?: 'no home page', false);
    if (in_array('added', $r, true)) {
      if (class_exists('\Elementor\Plugin') && isset(\Elementor\Plugin::$instance->files_manager)) \Elementor\Plugin::$instance->files_manager->clear_cache();
      do_action('litespeed_purge_all');
    }
  }
  public static function add_seating($id) {
    $raw = get_post_meta($id, '_elementor_data', true);
    if (!$raw || !is_string($raw)) return 'not Elementor';
    if (strpos($raw, 'tj-el-seat') !== false || strpos($raw, '"tj_seating"') !== false) return 'already there';
    $data = json_decode($raw, true);
    if (!is_array($data)) return 'unreadable';
    $done = false;
    $walk = function (array $els) use (&$walk, &$done) {
      $out = [];
      foreach ($els as $e) {
        if (!$done && !empty($e['elements']) && is_array($e['elements'])) $e['elements'] = $walk($e['elements']);
        $out[] = $e;
        if ($done) continue;
        $cls = ' ' . (string) ($e['settings']['css_classes'] ?? '') . ' ';
        if (($e['elType'] ?? '') === 'container' && strpos($cls, ' tj-el-tg ') !== false) { $out[] = self::seating(); $done = true; }
        elseif (($e['widgetType'] ?? '') === 'tj_ticketgen') { $out[] = self::w('tj_seating', []); $done = true; }
      }
      return $out;
    };
    $data = $walk($data);
    if (!$done) return 'no Ticket Generator';
    if (!get_post_meta($id, '_tj_before_seating', true)) update_post_meta($id, '_tj_before_seating', wp_slash($raw));
    update_post_meta($id, '_elementor_data', wp_slash(wp_json_encode($data)));
    delete_post_meta($id, '_elementor_css'); delete_post_meta($id, '_elementor_element_cache');
    return 'added';
  }
  /** Names the home page containers in the Navigator and swaps the two code widgets for native ones. */
  public static function home_data(array $data, &$changed) {
    $name = function (array &$e, $t) use (&$changed) { if (($e['settings']['_title'] ?? '') === '') { $e['settings'] = (array) $e['settings']; $e['settings']['_title'] = $t; $changed = true; } };
    $has = function ($e, $type) use (&$has) { foreach ((array) ($e['elements'] ?? []) as $x) { if (($x['widgetType'] ?? '') === $type || $has($x, $type)) return true; } return false; };
    $walk = function (array $els, $depth) use (&$walk, $name, $has, &$changed) {
      $out = [];
      foreach ($els as $e) {
        $e['settings'] = (array) ($e['settings'] ?? []);
        if (($e['widgetType'] ?? '') === 'tj_cta') { $out[] = self::hero_cta($e['settings']); $changed = true; continue; }
        if (($e['widgetType'] ?? '') === 'tj_seating') { $out[] = self::seating(); $changed = true; continue; }
        if (($e['widgetType'] ?? '') === 'tj_ticketgen') { $out[] = self::ticketgen(['title' => $e['settings']['title'] ?? '', 'text' => $e['settings']['text'] ?? '', 'button' => $e['settings']['button'] ?? '']); $changed = true; continue; }
        if (($e['elType'] ?? '') === 'container') {
          if ($depth === 0) $name($e, 'Home page');
          elseif ($has($e, 'tj_search') && !$has($e, 'heading')) $name($e, 'Hero Section');
          elseif ($has($e, 'tj_search')) $name($e, (($e['settings']['css_classes'] ?? '') === 'tj-hero-box') ? 'Hero Section' : 'Hero text & search');
          elseif ($has($e, 'button') && $has($e, 'heading')) $name($e, 'Call to Action');
          elseif ($has($e, 'heading')) $name($e, 'Text');
          if (($e['settings']['css_classes'] ?? '') === 'tj-hero-box') { $e['settings']['_title'] = 'Hero Section'; }
          $e['elements'] = $walk((array) ($e['elements'] ?? []), $depth + 1);
        }
        $out[] = $e;
      }
      return $out;
    };
    return $walk($data, 0);
  }

  // ------------------------------------------------------------------ run
  private static function backup($id) {
    if (get_post_meta($id, self::BACKUP, true)) return;
    $p = get_post($id);
    update_post_meta($id, self::BACKUP, wp_slash(wp_json_encode([
      'content' => $p->post_content,
      'excerpt' => $p->post_excerpt,
      'thumb' => (int) get_post_thumbnail_id($id),
      'mode' => get_post_meta($id, '_elementor_edit_mode', true),
      'data' => get_post_meta($id, '_elementor_data', true),
      'type' => get_post_meta($id, '_elementor_template_type', true),
      'template' => get_post_meta($id, '_wp_page_template', true),
    ])));
  }
  private static function save_data($id, array $data, $type = 'wp-page') {
    update_post_meta($id, '_elementor_edit_mode', 'builder');
    if (!get_post_meta($id, '_elementor_template_type', true) || $type !== 'wp-page') update_post_meta($id, '_elementor_template_type', $type);
    update_post_meta($id, '_elementor_version', defined('ELEMENTOR_VERSION') ? ELEMENTOR_VERSION : '3.0.0');
    update_post_meta($id, '_elementor_data', wp_slash(wp_json_encode($data)));
    update_post_meta($id, self::META, TJ_VERSION);
    delete_post_meta($id, '_elementor_css');
    delete_post_meta($id, '_elementor_element_cache');
  }
  /** Excerpt from the banner text and the site logo as featured image, only when the page has none. */
  private static function describe($id, array $data) {
    if (get_post($id)->post_excerpt === '') {
      $lead = '';
      $find = function ($els) use (&$find, &$lead) { foreach ($els as $e) { if ($lead !== '') return; if (($e['widgetType'] ?? '') === 'text-editor' && strpos((string) ($e['settings']['_css_classes'] ?? ''), 'tj-el-lead') !== false && strpos((string) $e['settings']['_css_classes'], 'tj-el-updated') === false) { $lead = trim(wp_strip_all_tags($e['settings']['editor'])); return; } if (!empty($e['elements'])) $find($e['elements']); } };
      $find($data);
      if ($lead !== '') wp_update_post(['ID' => $id, 'post_excerpt' => html_entity_decode(wp_trim_words($lead, 40, '…'), ENT_QUOTES, 'UTF-8')]);
    }
    if (!get_post_thumbnail_id($id)) { $logo = (int) get_theme_mod('custom_logo'); if ($logo) set_post_thumbnail($id, $logo); }
  }
  private static function elementor_on() { return did_action('elementor/loaded') || defined('ELEMENTOR_VERSION'); }

  /** The whole conversion. Returns a report (what was converted, what still depends on code). */
  /** Rebuilds one TicketJunkies block page in Elementor (used for the FAQ page added later). */
  public static function convert_one($p) {
    if (!$p || !self::elementor_on()) return false;
    self::$side = get_post_meta($p->ID, '_wp_page_template', true) === 'elementor_canvas' ? 20 : 40;
    list($data) = self::from_blocks($p->post_content, get_the_title($p));
    if (!$data) return false;
    self::backup($p->ID);
    self::save_data($p->ID, $data);
    update_post_meta($p->ID, '_wp_page_template', 'elementor_header_footer');
    self::describe($p->ID, $data);
    if (class_exists('\Elementor\Plugin') && isset(\Elementor\Plugin::$instance->files_manager)) \Elementor\Plugin::$instance->files_manager->clear_cache();
    return true;
  }
  public static function convert() {
    $r = ['pages' => [], 'kept' => [], 'notes' => [], 'header' => '', 'footer' => ''];
    if (!self::elementor_on()) { $r['notes'][] = 'Elementor is not active: nothing converted.'; return $r; }
    // 1) content pages
    foreach (self::PAGES as $what) {
      $p = class_exists('TJ_Pages') ? TJ_Pages::find_page($what) : null;
      if (!$p) continue;
      $mode = get_post_meta($p->ID, '_elementor_edit_mode', true);
      $raw = get_post_meta($p->ID, '_elementor_data', true);
      if ($mode === 'builder' && is_string($raw) && strlen($raw) > 10) { $r['kept'][] = get_the_title($p) . ' (already built in Elementor)'; continue; }
      self::$side = get_post_meta($p->ID, '_wp_page_template', true) === 'elementor_canvas' ? 20 : 40;
      list($data, $notes) = self::from_blocks($p->post_content, get_the_title($p));
      if (!$data) { $r['kept'][] = get_the_title($p) . ' (empty)'; continue; }
      self::backup($p->ID);
      self::save_data($p->ID, $data);
      update_post_meta($p->ID, '_wp_page_template', 'elementor_header_footer');
      self::describe($p->ID, $data);
      $r['pages'][] = html_entity_decode(get_the_title($p));
      $r['notes'] = array_merge($r['notes'], $notes);
    }
    // 2) TicketJunkies app pages: home (native pieces + names) and the app screens (names)
    foreach ((array) get_option('tj_pages', []) as $key => $id) {
      $id = (int) $id;
      if (!$id || get_post_meta($id, '_elementor_edit_mode', true) !== 'builder') continue;
      $data = json_decode((string) get_post_meta($id, '_elementor_data', true), true);
      if (!is_array($data) || !$data) continue;
      $changed = false;
      if ($key === 'home') {
        $data = self::home_data($data, $changed);
      } else {
        foreach ($data as &$top) if (($top['elType'] ?? '') === 'container' && empty($top['settings']['_title'])) { $top['settings'] = (array) $top['settings']; $top['settings']['_title'] = get_the_title($id) . ' screen'; $changed = true; }
        unset($top);
      }
      if (!$changed) continue;
      self::backup($id);
      self::save_data($id, $data);
      $r['pages'][] = html_entity_decode(get_the_title($id));
    }
    // 3) header & footer templates: named, and used across the site
    $hf = (array) get_option('tj_hf_templates', []);
    foreach (['header' => 'Header', 'footer' => 'Footer'] as $k => $label) {
      $tid = (int) ($hf[$k] ?? 0);
      if (!$tid || !get_post($tid)) continue;
      $data = json_decode((string) get_post_meta($tid, '_elementor_data', true), true);
      if (is_array($data) && isset($data[0]['settings'])) {
        $data[0]['settings'] = (array) $data[0]['settings'];
        if (empty($data[0]['settings']['_title'])) { self::backup($tid); $data[0]['settings']['_title'] = $label; self::save_data($tid, $data, get_post_meta($tid, '_elementor_template_type', true) ?: 'page'); }
      }
    }
    $prev = ['hdr' => get_theme_mod('tj_hdr_source', 'tj'), 'ftr' => get_theme_mod('tjt_footer_source', 'theme')];
    if (!get_option('tj_el_native_prev')) update_option('tj_el_native_prev', $prev, false);
    if (!empty($hf['header']) && get_post((int) $hf['header']) && $prev['hdr'] === 'tj') { set_theme_mod('tj_hdr_source', 'template'); set_theme_mod('tj_hdr_template', (int) $hf['header']); $r['header'] = 'Elementor template "' . get_the_title((int) $hf['header']) . '"'; }
    if (!empty($hf['footer']) && get_post((int) $hf['footer']) && $prev['ftr'] === 'theme') { set_theme_mod('tjt_footer_source', 'template'); set_theme_mod('tjt_footer_template', (int) $hf['footer']); $r['footer'] = 'Elementor template "' . get_the_title((int) $hf['footer']) . '"'; }
    if (class_exists('\Elementor\Plugin') && isset(\Elementor\Plugin::$instance->files_manager)) \Elementor\Plugin::$instance->files_manager->clear_cache();
    do_action('litespeed_purge_all');
    update_option('tj_el_native_report', $r, false);
    return $r;
  }
  /** Puts every changed page (and the header / footer choice) back the way it was before the conversion. */
  public static function undo() {
    $ids = get_posts(['post_type' => ['page', 'elementor_library'], 'post_status' => 'any', 'posts_per_page' => -1, 'fields' => 'ids', 'meta_key' => self::BACKUP]);
    foreach ($ids as $id) {
      $b = json_decode((string) get_post_meta($id, self::BACKUP, true), true);
      if (!is_array($b)) continue;
      wp_update_post(['ID' => $id, 'post_content' => $b['content']] + (array_key_exists('excerpt', $b) ? ['post_excerpt' => $b['excerpt']] : []));
      if (array_key_exists('thumb', $b)) { if ($b['thumb']) set_post_thumbnail($id, (int) $b['thumb']); else delete_post_thumbnail($id); }
      foreach (['mode' => '_elementor_edit_mode', 'data' => '_elementor_data', 'type' => '_elementor_template_type', 'template' => '_wp_page_template'] as $k => $m) {
        if (isset($b[$k]) && $b[$k] !== '' && $b[$k] !== null) update_post_meta($id, $m, $k === 'data' ? wp_slash($b[$k]) : $b[$k]); else delete_post_meta($id, $m);
      }
      delete_post_meta($id, self::BACKUP); delete_post_meta($id, self::META); delete_post_meta($id, '_elementor_css'); delete_post_meta($id, '_elementor_element_cache');
    }
    $prev = get_option('tj_el_native_prev');
    if (is_array($prev)) { set_theme_mod('tj_hdr_source', $prev['hdr']); set_theme_mod('tjt_footer_source', $prev['ftr']); }
    delete_option('tj_el_native_prev'); delete_option('tj_el_native_report');
    if (class_exists('\Elementor\Plugin') && isset(\Elementor\Plugin::$instance->files_manager)) \Elementor\Plugin::$instance->files_manager->clear_cache();
    do_action('litespeed_purge_all');
    return count($ids);
  }
  /** Widens the converted info pages to the home page's width (v2.0.94). Runs once; returns how many pages changed. */
  public static function widen() {
    $ids = get_posts(['post_type' => 'page', 'post_status' => 'any', 'posts_per_page' => -1, 'fields' => 'ids', 'meta_key' => self::META]);
    $n = 0;
    foreach ($ids as $id) {
      $data = json_decode((string) get_post_meta($id, '_elementor_data', true), true);
      if (!is_array($data)) continue;
      $changed = false;
      foreach ($data as &$top) {
        if (($top['elType'] ?? '') !== 'container' || !is_array($top['settings'] ?? null)) continue;
        $s = &$top['settings'];
        if (strpos(' ' . ($s['css_classes'] ?? '') . ' ', ' tj-el-sec ') === false || (int) ($s['boxed_width']['size'] ?? 0) !== 940) { unset($s); continue; }
        $s['boxed_width'] = ['unit' => 'px', 'size' => self::WIDE, 'sizes' => []];
        foreach (['padding', 'padding_tablet', 'padding_mobile'] as $k) {
          $p = is_array($s[$k] ?? null) ? $s[$k] : self::pad(0);
          $p['left'] = $p['right'] = (string) self::WIDE_SIDE; $p['isLinked'] = false; $p['unit'] = $p['unit'] ?? 'px';
          $s[$k] = $p;
        }
        unset($s);
        $changed = true;
      }
      unset($top);
      if (!$changed) continue;
      update_post_meta($id, '_elementor_data', wp_slash(wp_json_encode($data)));
      delete_post_meta($id, '_elementor_css'); delete_post_meta($id, '_elementor_element_cache');
      $n++;
    }
    if ($n) {
      if (class_exists('\Elementor\Plugin') && isset(\Elementor\Plugin::$instance->files_manager)) \Elementor\Plugin::$instance->files_manager->clear_cache();
      do_action('litespeed_purge_all');
    }
    return $n;
  }
  public static function widen_once() {
    if (get_option('tj_el_wide_v1') || !current_user_can('manage_options')) return;
    update_option('tj_el_wide_v1', 1, false);
    self::widen();
  }
  public static function run_once() {
    if (get_option(self::OPT) || !current_user_can('manage_options') || !self::elementor_on()) return;
    update_option(self::OPT, 1, false);
    self::convert();
  }
  public static function action() {
    if (!current_user_can('manage_options') || !check_admin_referer('tj_el_native')) wp_die('Not allowed');
    $do = sanitize_key($_POST['tj_do'] ?? '');
    if ($do === 'undo') { self::undo(); $msg = 'undone'; }
    else { if ($do === 'redo') self::undo(); self::convert(); $msg = 'converted'; }
    wp_safe_redirect(add_query_arg(['page' => 'ticketjunkies', 'tj_el' => $msg], admin_url('admin.php')) . '#tj-el-native');
    exit;
  }
  /** Box on TicketJunkies → Start here. */
  public static function admin_box() {
    $r = get_option('tj_el_native_report');
    echo '<h2 id="tj-el-native" style="margin-top:28px">Pages built with Elementor</h2>';
    if (isset($_GET['tj_el'])) echo '<div class="notice notice-success inline"><p>' . ($_GET['tj_el'] === 'undone' ? 'Done: the pages are back the way they were before.' : 'Done: the pages are rebuilt with Elementor widgets.') . '</p></div>';
    if (is_array($r) && $r['pages']) {
      echo '<p>These pages are built from normal Elementor sections and widgets: open one and click <b>Edit with Elementor</b> to change any heading, text, picture, button or background.</p><ul style="list-style:disc;margin-left:20px">';
      foreach ($r['pages'] as $t) echo '<li>' . esc_html($t) . '</li>';
      echo '</ul>';
      if (!empty($r['header']) || !empty($r['footer'])) echo '<p>Header: ' . esc_html($r['header'] ?: 'unchanged') . ' · Footer: ' . esc_html($r['footer'] ?: 'unchanged') . ' (change it in <a href="' . esc_url(admin_url('customize.php')) . '">Customize</a>).</p>';
    } else echo '<p>Rebuild the About, Contact, Terms, Privacy, Refund Policy and Blog pages and the home page sections from Elementor widgets.</p>';
    echo '<form method="post" action="' . esc_url(admin_url('admin-post.php')) . '" style="display:flex;gap:8px;flex-wrap:wrap">';
    wp_nonce_field('tj_el_native');
    echo '<input type="hidden" name="action" value="tj_el_native" />';
    if (is_array($r) && $r['pages']) echo '<button class="button" name="tj_do" value="undo" onclick="return confirm(\'Put these pages back the way they were before they were rebuilt with Elementor? Changes made in Elementor since then are lost.\')">Undo: put the old pages back</button>';
    else echo '<button class="button button-primary" name="tj_do" value="convert">Rebuild the pages with Elementor widgets</button>';
    echo '</form>';
  }

  // ------------------------------------------------------------------ front end
  public static function body_class($c) {
    if (is_user_logged_in() && class_exists('TJ_Store') && method_exists('TJ_Store', 'role_of')) {
      $role = TJ_Store::role_of(wp_get_current_user());
      if ($role) $c[] = 'tj-role-' . sanitize_html_class($role);
    }
    return $c;
  }
  private static function needs_css() {
    if (isset($_GET['elementor-preview'])) return true;
    if (!is_singular()) return false;
    $id = get_queried_object_id();
    return (bool) get_post_meta($id, self::META, true);
  }
  /** The look of the rebuilt pages. Plain class rules, so anything set in Elementor's sidebar wins over them. */
  public static function css() {
    if (!self::needs_css()) return;
    echo '<style id="tj-el-native">
.tj-el-page{--ti-ink:var(--tjt-ink,#1b1f2a);--ti-muted:var(--tjt-muted,#5b6475);--ti-card:var(--tjt-card,#fff);--ti-line:var(--tjt-line,#e5e7eb);--ti-orange:var(--tjt-primary,#eb742a);--ti-blue:var(--tjt-secondary,#376eb8);color:var(--ti-ink);font-size:1.04rem;line-height:1.7}
:root[data-theme="dark"] .tj-el-page{--ti-ink:#e9ecf3;--ti-muted:#a3adbf;--ti-card:#161b26;--ti-line:#283042;--ti-blue:#7fb0f0}
.tj-el-page.tj-el-first{padding-top:clamp(20px,4vw,40px)}
.tj-el-page.tj-el-last{padding-bottom:56px}
.tj-el-page .elementor-widget-text-editor{color:var(--ti-ink);font-size:1.04rem;line-height:1.7}
.tj-el-page .elementor-widget-text-editor p,.tj-el-page .elementor-widget-text-editor ul,.tj-el-page .elementor-widget-text-editor ol{margin:0 0 1em}
.tj-el-page .elementor-widget-text-editor ul,.tj-el-page .elementor-widget-text-editor ol{padding-left:1.3em}
.tj-el-page .elementor-widget-text-editor li{margin:.3em 0}
.tj-el-page .elementor-widget-text-editor a{color:var(--ti-blue);font-weight:600}
.tj-el-page .elementor-widget-heading .elementor-heading-title{color:var(--ti-ink);line-height:1.25}
.tj-el-page .elementor-widget.tj-el-h2{margin-block:3rem .9rem}
.tj-el-page.tj-el-first .elementor-widget.tj-el-h2:first-child{margin-block-start:0}
.tj-el-h2 .elementor-heading-title{font-size:clamp(1.35rem,2.4vw,1.7rem)}
.tj-el-page .elementor-widget.tj-el-h3{margin-block:1.8rem .5rem}
.tj-el-h3 .elementor-heading-title{font-size:1.12rem}
.tj-el-hero{margin-bottom:28px;color:#fff}
.tj-el-page .tj-el-hero .elementor-heading-title,.tj-el-page .tj-el-hero .elementor-widget-text-editor{color:#fff}
.tj-el-kicker{align-self:flex-start}
.tj-el-kicker .elementor-heading-title{display:inline-block;font-size:.78rem!important;font-weight:800;letter-spacing:1.4px;text-transform:uppercase;background:rgba(255,255,255,.18);padding:5px 12px;border-radius:999px;line-height:1.4}
.tj-el-h1{margin:.4rem 0 .6rem}
.tj-el-h1 .elementor-heading-title{font-family:Anton,Impact,"Arial Narrow",sans-serif;font-weight:400;text-transform:uppercase;letter-spacing:.5px;font-size:clamp(2.2rem,6vw,3.6rem);line-height:1.02}
.tj-el-page .tj-el-hero>.tj-el-lead,.tj-el-page .tj-el-hero>.e-con-inner>.tj-el-lead,.tj-el-page .tj-el-lead{max-width:none;font-size:clamp(1rem,1.6vw,1.15rem)}
.tj-el-page .tj-el-hero .tj-el-lead{color:rgba(255,255,255,.95)}
.tj-el-lead p{margin:0!important}
.tj-el-updated{margin-top:14px;font-size:.9rem!important;opacity:.85}
.tj-el-cta{margin-top:22px}
.tj-el-band .tj-el-cta{margin-top:10px}
.tj-el-btn .elementor-button,.tj-el-tg-btn .elementor-button{background:var(--ti-orange,#eb742a);color:#fff;font-weight:700;border-radius:12px;padding:12px 22px;font-size:1rem;line-height:1.2;font-family:inherit}
.tj-el-btn .elementor-button:hover{filter:brightness(1.06);color:#fff}
.tj-el-ghost .elementor-button{background:rgba(255,255,255,.16);border:1px solid rgba(255,255,255,.55)}
.tj-el-green .elementor-button{background:#84d65f;color:#12161f}
.tj-el-grid{margin:18px 0 8px}
.tj-el-card{background:var(--ti-card);border:1px solid var(--ti-line);border-radius:16px;box-shadow:0 6px 20px rgba(20,30,60,.06)}
.tj-el-ico .elementor-heading-title{font-size:1.6rem;line-height:1.2;margin-bottom:8px}
.tj-el-card-title .elementor-heading-title{font-size:1.05rem;font-weight:700;margin-bottom:4px;line-height:1.4}
.tj-el-page .tj-el-card-text{color:var(--ti-muted);font-size:.95rem;line-height:1.55}
.tj-el-card-text p{margin:0!important}
.tj-el-link{margin-top:8px}
.tj-el-link .elementor-button{background:none;padding:0;color:var(--ti-blue);font-weight:600;font-size:1rem;border-radius:0}
.tj-el-link .elementor-button:hover{text-decoration:underline;color:var(--ti-blue)}
.tj-el-band{background:var(--ti-card);border:1px solid var(--ti-line);border-left:5px solid #84d65f;border-radius:14px;margin:24px 0}
.tj-el-band .elementor-widget-text-editor p:last-child{margin-bottom:0}
.tj-el-toc{background:var(--ti-card);border:1px solid var(--ti-line);border-radius:16px;margin:0 0 10px}
.tj-el-toc-title .elementor-heading-title{font-size:1.04rem;font-weight:700;margin-bottom:6px}
.tj-el-page .tj-el-toc-list ol{columns:2;column-gap:28px;margin:0;font-size:.95rem}
.tj-el-toc-list li{margin:0 0 .4em;break-inside:avoid}
.tj-el-page .elementor-widget-tj_contact_form,.tj-el-page .elementor-widget-tj_blog{margin-top:6px}
@media (max-width:640px){.tj-el-page .tj-el-toc-list ol{columns:1}}
/* home: Become an organizer */
.tj-el-hero-cta{margin-top:22px}
.tj-el-hero-cta-text,.tj-el-hero-cta-text p{color:#fff;font-size:.95rem;margin:0}
.tj-el-hero-cta-link .elementor-button{background:none;padding:0;color:#fff;text-decoration:underline;font-weight:600;font-size:.95rem;border-radius:0}
.tj-el-hero-cta-link .elementor-button:hover{color:#fff}
body.tj-role-organizer .tj-el-hide-org,body:not(.tj-role-organizer) .tj-el-org-only{display:none}
.elementor-editor-active .tj-el-org-only{display:block!important;opacity:.6}
/* home: Ticket Generator */
.tj-el-tg{position:relative;overflow:hidden;border-radius:24px;color:#fff;margin-top:18px;background:radial-gradient(120% 140% at 100% 0%,rgba(235,116,42,.38),transparent 55%),radial-gradient(90% 120% at 0% 100%,rgba(55,110,184,.45),transparent 60%),#10141d;box-shadow:0 18px 50px rgba(10,14,25,.35)}
.tj-el-tg>.e-con-inner>.tj-el-tg-copy,.tj-el-tg>.tj-el-tg-copy{flex:1 1 0;min-width:0}
.tj-el-tg>.e-con-inner>.tj-el-tg-art,.tj-el-tg>.tj-el-tg-art{flex:1.05 1 0;min-width:0}
.tj-el-tg-kicker{align-self:flex-start}
.tj-el-tg-kicker .elementor-heading-title{display:inline-block;font-size:.74rem;font-weight:800;letter-spacing:1.2px;text-transform:uppercase;color:#ffd166;background:rgba(255,209,102,.12);border:1px solid rgba(255,209,102,.35);padding:5px 12px;border-radius:999px;line-height:1.4}
.tj-el-tg-h2{margin:12px 0 10px}
.tj-el-tg-h2 .elementor-heading-title{font-family:Anton,Impact,sans-serif;font-weight:400;text-transform:uppercase;letter-spacing:.5px;font-size:clamp(2rem,4.2vw,3.2rem);line-height:1.02;color:#fff}
.tj-el-tg-lead,.tj-el-tg-lead p{margin:0 0 16px;font-size:1.04rem;line-height:1.6;color:rgba(255,255,255,.86)}
.tj-el-tg-lead p{margin:0}
.tj-el-tg-pts{margin-bottom:20px}
.tj-el-tg-ico{flex:none}
.tj-el-tg-ico .elementor-heading-title{width:36px;height:36px;border-radius:10px;display:grid;place-items:center;background:rgba(255,255,255,.09);font-size:1.1rem;line-height:1}
.tj-el-tg-pt-title .elementor-heading-title{font-size:.95rem;font-weight:700;color:#fff;line-height:1.35}
.tj-el-tg-pt-text,.tj-el-tg-pt-text p{font-size:.84rem;line-height:1.45;color:rgba(255,255,255,.7);margin:0}
.tj-el-tg-btn .elementor-button{font-size:1.05rem;padding:13px 24px;box-shadow:0 10px 26px rgba(235,116,42,.4)}
.tj-el-tg-note,.tj-el-tg-note p{font-size:.84rem;color:rgba(255,255,255,.66);max-width:300px;margin:0}
.tj-el-tg-art{position:relative;min-height:clamp(230px,26vw,340px);align-self:center;justify-content:center}
.tj-el-tg-t{position:absolute;width:96%;transition:transform .35s ease}
.tj-el-tg-t img{width:100%;height:auto;border-radius:10px;box-shadow:0 18px 40px rgba(0,0,0,.5);display:block}
.tj-el-tg-t1{top:4%;left:0;transform:rotate(-5deg);z-index:1}
.tj-el-tg-t2{bottom:4%;right:0;transform:rotate(4deg);z-index:2}
.tj-el-tg:hover .tj-el-tg-t1{transform:rotate(-2deg) translateY(-6px)}
.tj-el-tg:hover .tj-el-tg-t2{transform:rotate(1.5deg) translateY(4px)}
.tj-el-tg-badge{position:absolute;z-index:3;left:6%;bottom:0;width:auto}
.tj-el-tg-badge .elementor-heading-title{display:inline-block;background:#eb742a;color:#fff;font-weight:800;font-size:.8rem;padding:7px 12px;border-radius:999px;box-shadow:0 8px 20px rgba(0,0,0,.35);line-height:1.3}
@media (max-width:1024px){.tj-el-tg>.e-con-inner>.tj-el-tg-copy,.tj-el-tg>.tj-el-tg-copy,.tj-el-tg>.e-con-inner>.tj-el-tg-art,.tj-el-tg>.tj-el-tg-art{flex:none;width:100%}
  .tj-el-tg-art{order:-1;min-height:0;display:grid;gap:12px;padding-bottom:18px}.tj-el-tg-t{position:static;width:100%;transform:none!important}.tj-el-tg-badge{left:12px}}
/* home: Seated events (v2.0.101), same box as the Ticket Generator with the seat map on the left */
.tj-el-seat{margin-top:28px;background:radial-gradient(120% 140% at 0% 0%,rgba(132,214,95,.26),transparent 55%),radial-gradient(90% 120% at 100% 100%,rgba(235,116,42,.36),transparent 60%),#10141d}
.tj-el-tg-art.tj-el-seat-art{min-height:0;padding-bottom:14px}
.tj-el-seat-map{width:100%}
.tj-el-seat-map img{display:block;width:100%;height:auto;border-radius:16px;border:3px solid rgba(255,255,255,.9);background:#f3f4f8;box-shadow:0 18px 40px rgba(0,0,0,.5);transform:rotate(-1.5deg);transition:transform .35s ease}
.tj-el-seat:hover .tj-el-seat-map img{transform:rotate(0) translateY(-4px)}
.tj-el-tg-badge.tj-el-seat-badge{left:auto;right:6%}
.tj-el-seat-badge .elementor-heading-title{background:#84d65f;color:#10141d}
@media (max-width:1024px){.tj-el-tg-badge.tj-el-seat-badge{right:12px;left:auto}.tj-el-seat-map img{transform:none!important}}
@media (max-width:560px){.tj-el-tg-kicker .elementor-heading-title{font-size:.64rem;letter-spacing:.6px}.tj-el-tg-btn,.tj-el-tg-btn .elementor-button{width:100%;justify-content:center}.tj-el-tg-note,.tj-el-tg-note p{max-width:none}}
</style>' . "\n";
  }
}
