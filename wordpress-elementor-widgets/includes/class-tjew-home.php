<?php
if (!defined('ABSPATH')) exit;

/**
 * Rebuilds the home page from native Elementor containers and the Ticket Junkies widgets.
 * Runs only when the button on TicketJunkies → Elementor Widgets is pressed. The page's previous Elementor data is saved
 * first, and "Undo" puts it back. The old shortcodes and the TicketJunkies plugin keep working either way.
 */
class TJEW_Home {
  const BACKUP = '_tjew_home_backup';
  const META = '_tjew_home';

  public static function init() {
    add_action('admin_menu', [__CLASS__, 'menu'], 30);
    add_action('admin_post_tjew_home', [__CLASS__, 'action']);
  }

  /** The page used as the home page (Settings → Reading), else the TicketJunkies home page. */
  public static function front_id() {
    $id = (int) get_option('page_on_front');
    if (!$id) { $p = (array) get_option('tj_pages', []); $id = (int) ($p['home'] ?? 0); }
    return $id && get_post($id) ? $id : 0;
  }

  // ------------------------------------------------------------------ element builders
  private static function eid() { return substr(md5(uniqid('', true) . wp_rand()), 0, 7); }
  private static function c($title, array $els, array $s = [], $inner = true) {
    $s = array_merge(['_title' => $title, 'flex_direction' => 'column'], $inner ? ['content_width' => 'full', 'padding' => self::px(0)] : [], $s);
    return ['id' => self::eid(), 'elType' => 'container', 'settings' => $s, 'elements' => $els, 'isInner' => $inner];
  }
  private static function w($type, array $s = []) { return ['id' => self::eid(), 'elType' => 'widget', 'widgetType' => $type, 'settings' => $s, 'elements' => []]; }
  private static function px($t, $r = null, $b = null, $l = null) {
    return ['unit' => 'px', 'top' => (string) $t, 'right' => (string) ($r ?? $t), 'bottom' => (string) ($b ?? $t), 'left' => (string) ($l ?? ($r ?? $t)), 'isLinked' => false];
  }
  private static function gap($n) { return ['unit' => 'px', 'size' => $n, 'column' => (string) $n, 'row' => (string) $n]; }

  /** Admin Panel → Settings → Page sections for the home page: [key => row] */
  private static function sections() {
    $s = class_exists('TJ_REST') && method_exists('TJ_REST', 'settings') ? TJ_REST::settings() : [];
    $out = [];
    foreach ((array) ($s['pages']['home'] ?? []) as $r) if (is_array($r) && !empty($r['k'])) $out[$r['k']] = $r;
    return $out;
  }
  /** Kit colours / fonts the home page can link to (Site Settings → Global Colors & Fonts), when the kit has them */
  private static function kit() {
    $kit = (int) get_option('elementor_active_kit');
    $k = $kit ? (array) get_post_meta($kit, '_elementor_page_settings', true) : [];
    $col = []; foreach ((array) ($k['system_colors'] ?? []) as $c) if (!empty($c['_id'])) $col[$c['_id']] = strtoupper((string) ($c['color'] ?? ''));
    $fonts = []; foreach ((array) ($k['custom_typography'] ?? []) as $t) if (!empty($t['_id'])) $fonts[$t['_id']] = 1;
    return ['primary' => ($col['primary'] ?? '') === '#376EB8', 'accent' => ($col['accent'] ?? '') === '#EB742A', 'tjhero' => isset($fonts['tjhero'])];
  }

  /** The new home page: the same sections and look as the original, each one its own Elementor element. */
  public static function build() {
    $sec = self::sections();
    $on = function ($k) use ($sec) { return !isset($sec[$k]) || !empty($sec[$k]['on']); };
    $txt = function ($k, $f, $d) use ($sec) { $v = isset($sec[$k][$f]) ? trim((string) $sec[$k][$f]) : ''; return $v !== '' ? $v : $d; };
    $kit = self::kit();

    // ----- Hero: container background (gradient, or a picture with the brand tint), native Heading, Text Editor, search and buttons
    $h = ['_title' => 'Hero heading', 'title' => $txt('hero', 'title', 'Get your ticket fix.'), 'header_size' => 'h1', 'title_color' => '#FFFFFF',
      'typography_typography' => 'custom', 'typography_font_family' => 'Anton', 'typography_font_weight' => '400', 'typography_text_transform' => 'uppercase',
      'typography_font_size' => ['unit' => 'px', 'size' => 60, 'sizes' => []], 'typography_font_size_tablet' => ['unit' => 'px', 'size' => 46, 'sizes' => []],
      'typography_font_size_mobile' => ['unit' => 'px', 'size' => 38, 'sizes' => []], 'typography_line_height' => ['unit' => 'em', 'size' => 1.05, 'sizes' => []]];
    if ($kit['tjhero']) $h['__globals__'] = ['typography_typography' => 'globals/typography?id=tjhero'];
    $sub = ['_title' => 'Hero subtitle', 'editor' => '<p>' . esc_html($txt('hero', 'text', 'Discover the hottest parties, concerts, comedy shows and festivals — or launch your own event and start selling tickets in minutes.')) . '</p>',
      'text_color' => '#FFFFFF', 'typography_typography' => 'custom', 'typography_font_size' => ['unit' => 'px', 'size' => 18, 'sizes' => []],
      'typography_font_size_tablet' => ['unit' => 'px', 'size' => 17, 'sizes' => []], 'typography_font_size_mobile' => ['unit' => 'px', 'size' => 15, 'sizes' => []]];
    $cta = class_exists('TJ_ElNative') ? TJ_ElNative::hero_cta() : self::w('tj_cta');
    if (isset($cta['settings'])) { $cta['settings'] = (array) $cta['settings']; $cta['settings']['_title'] = 'Hero buttons'; }
    $hero_in = self::c('Hero text & search', [
      self::w('heading', $h),
      self::w('text-editor', $sub),
      self::w('tje_search', ['_title' => 'Event search']),
      $cta,
    ], ['flex_gap' => self::gap(12)]);
    $hs = ['flex_direction' => 'row', 'flex_direction_tablet' => 'column', 'flex_justify_content' => 'space-between', 'flex_align_items' => 'flex-start', 'flex_wrap' => 'nowrap',
      // the original look from Elementor's own settings: blue with an orange glow bottom-left (Background) and a green glow top-right (Background Overlay)
      'background_background' => 'gradient', 'background_gradient_type' => 'radial', 'background_gradient_position' => 'bottom left',
      'background_color' => 'rgba(235,116,42,0.82)', 'background_color_stop' => ['unit' => '%', 'size' => 0, 'sizes' => []],
      'background_color_b' => '#2A5594', 'background_color_b_stop' => ['unit' => '%', 'size' => 48, 'sizes' => []],
      'background_overlay_background' => 'gradient', 'background_overlay_gradient_type' => 'radial', 'background_overlay_gradient_position' => 'top right',
      'background_overlay_color' => 'rgba(132,214,95,0.55)', 'background_overlay_color_stop' => ['unit' => '%', 'size' => 0, 'sizes' => []],
      'background_overlay_color_b' => 'rgba(132,214,95,0)', 'background_overlay_color_b_stop' => ['unit' => '%', 'size' => 38, 'sizes' => []],
      'background_overlay_opacity' => ['unit' => 'px', 'size' => 1, 'sizes' => []],
      'background_position' => 'center center', 'background_size' => 'cover', 'background_repeat' => 'no-repeat',
      'border_radius' => self::px(22), 'padding' => self::px(56, 48), 'padding_mobile' => self::px(30, 20), 'margin' => self::px(0, 0, 30, 0), 'css_classes' => 'tj-hero-box'];
    $hero = self::c('Hero Section', [$hero_in], $hs);

    // ----- the rest of the page, in the original order
    $els = [];
    if ($on('bar')) $els[] = self::w('tje_weather', ['_title' => 'Clock & weather']);
    if ($on('hero')) $els[] = $hero;
    if ($on('chips')) $els[] = self::c('Category navigation', [self::w('tje_categories', ['_title' => 'Category filters'])]);
    $map = [];
    if ($on('map')) $map[] = self::w('tje_map', ['_title' => 'Live event map']);
    if ($on('calendar')) $map[] = self::w('tj_calendar', ['_title' => 'Calendar of events']);
    if ($map) $els[] = self::c('Event map & calendar', $map, ['flex_gap' => self::gap(0)]);
    if ($on('events')) $els[] = self::c('Event listings', [self::w('tje_grid', ['_title' => 'Event grid'])]);
    if ($on('ticketgen')) {
      $tg = class_exists('TJ_ElNative') ? TJ_ElNative::ticketgen(['title' => $txt('ticketgen', 'title', ''), 'text' => $txt('ticketgen', 'text', ''), 'button' => $txt('ticketgen', 'button', '')]) : self::w('tj_ticketgen');
      $els[] = $tg;
    }
    if ($on('seating')) $els[] = class_exists('TJ_ElNative') && method_exists('TJ_ElNative', 'seating') ? TJ_ElNative::seating(['title' => $txt('seating', 'title', ''), 'text' => $txt('seating', 'text', ''), 'button' => $txt('seating', 'button', '')]) : self::w('tj_seating');
    $more = [];
    if ($on('slider')) $more[] = self::w('tj_slider', ['_title' => 'Flyer slider']);
    if ($on('past')) $more[] = self::w('tj_past', ['_title' => 'Expired events']);
    if ($on('venues')) $more[] = self::w('tj_venues', ['_title' => 'Venues']);
    if ($on('cities')) $more[] = self::w('tj_cities', ['_title' => 'Popular cities']);
    if ($more) $els[] = self::c('More events, venues & cities', $more, ['flex_gap' => self::gap(0)]);

    // no extra gaps: each section keeps its own original spacing
    return [self::c('Home page', $els, ['content_width' => 'boxed', 'padding' => self::px(70, 10, 60, 10), 'padding_mobile' => self::px(40, 10, 50, 10), 'flex_gap' => self::gap(0)], false)];
  }

  // ------------------------------------------------------------------ run / undo
  public static function convert($id) {
    if (!$id || !get_post($id)) return new WP_Error('tjew', 'No home page found (Settings → Reading).');
    if (!get_post_meta($id, self::BACKUP, true)) {
      update_post_meta($id, self::BACKUP, wp_slash(wp_json_encode([
        'at' => current_time('mysql'), 'mode' => get_post_meta($id, '_elementor_edit_mode', true), 'data' => get_post_meta($id, '_elementor_data', true),
        'type' => get_post_meta($id, '_elementor_template_type', true), 'native' => get_post_meta($id, '_tj_el_native', true),
      ])));
    }
    $data = self::build();
    update_post_meta($id, '_elementor_edit_mode', 'builder');
    if (!get_post_meta($id, '_elementor_template_type', true)) update_post_meta($id, '_elementor_template_type', 'wp-page');
    update_post_meta($id, '_elementor_version', defined('ELEMENTOR_VERSION') ? ELEMENTOR_VERSION : '3.0.0');
    update_post_meta($id, '_elementor_data', wp_slash(wp_json_encode($data)));
    update_post_meta($id, self::META, TJEW_VERSION);
    // the hero buttons and Ticket Generator use the look of the TicketJunkies native pages
    if (class_exists('TJ_ElNative') && !get_post_meta($id, '_tj_el_native', true)) update_post_meta($id, '_tj_el_native', defined('TJ_VERSION') ? TJ_VERSION : '1');
    self::flush($id);
    return true;
  }
  public static function undo($id) {
    $b = json_decode((string) get_post_meta($id, self::BACKUP, true), true);
    if (!is_array($b)) return false;
    foreach (['mode' => '_elementor_edit_mode', 'data' => '_elementor_data', 'type' => '_elementor_template_type', 'native' => '_tj_el_native'] as $k => $m) {
      if (isset($b[$k]) && $b[$k] !== '' && $b[$k] !== null) update_post_meta($id, $m, $k === 'data' ? wp_slash($b[$k]) : $b[$k]); else delete_post_meta($id, $m);
    }
    delete_post_meta($id, self::BACKUP); delete_post_meta($id, self::META);
    self::flush($id);
    return true;
  }
  private static function flush($id) {
    delete_post_meta($id, '_elementor_css'); delete_post_meta($id, '_elementor_element_cache');
    if (class_exists('\Elementor\Plugin') && isset(\Elementor\Plugin::$instance->files_manager)) \Elementor\Plugin::$instance->files_manager->clear_cache();
    clean_post_cache($id);
    do_action('litespeed_purge_all');
  }

  // ------------------------------------------------------------------ admin page
  public static function menu() {
    global $admin_page_hooks;
    $parent = isset($admin_page_hooks['ticketjunkies']) ? 'ticketjunkies' : 'tools.php';
    add_submenu_page($parent, 'Ticket Junkies Elementor Widgets', 'Elementor Widgets', 'manage_options', 'tjew', [__CLASS__, 'page']);
  }
  public static function action() {
    if (!current_user_can('manage_options') || !check_admin_referer('tjew_home')) wp_die('Not allowed');
    $id = self::front_id();
    $do = sanitize_key($_POST['tjew_do'] ?? '');
    $msg = 'nothing';
    if ($do === 'undo') $msg = self::undo($id) ? 'undone' : 'nothing';
    elseif ($do === 'build') { $r = self::convert($id); $msg = is_wp_error($r) ? 'error' : 'built'; }
    wp_safe_redirect(add_query_arg(['page' => 'tjew', 'tjew' => $msg], admin_url('admin.php')));
    exit;
  }
  public static function page() {
    $id = self::front_id();
    $built = $id && get_post_meta($id, self::META, true);
    $backup = $id && get_post_meta($id, self::BACKUP, true);
    echo '<div class="wrap"><h1>Ticket Junkies Elementor Widgets</h1>';
    $m = sanitize_key($_GET['tjew'] ?? '');
    if ($m === 'built') echo '<div class="notice notice-success"><p>Done: the home page is rebuilt with Elementor containers and the Ticket Junkies widgets. Purge your cache (LiteSpeed Cache) if the old page still shows.</p></div>';
    if ($m === 'undone') echo '<div class="notice notice-success"><p>Done: the home page is back the way it was before.</p></div>';
    if ($m === 'error') echo '<div class="notice notice-error"><p>No home page was found. Choose one in Settings → Reading.</p></div>';
    if (!did_action('elementor/loaded') || !class_exists('TJ_Frontend')) echo '<div class="notice notice-warning"><p>Elementor and the TicketJunkies plugin must both be active.</p></div>';

    echo '<h2>Widgets</h2><p>In Elementor, open the <b>Ticket Junkies</b> group at the top of the widget panel. Each widget shows your live events and has its own <b>Content</b>, <b>Style</b> and <b>Advanced</b> settings:</p><ul style="list-style:disc;margin-left:20px">'
      . '<li><b>TJ Hero Section</b>: heading, subtitle, background picture or colours, overlay, search box and buttons.</li>'
      . '<li><b>TJ Event Search</b>: placeholder, button wording, layout, which filters show, colours and fonts.</li>'
      . '<li><b>TJ Weather</b>: location, °F / °C, forecast days, clock, colours and fonts.</li>'
      . '<li><b>TJ Category Filters</b>: which categories, names, icons, shape, colours and spacing.</li>'
      . '<li><b>TJ Live Event Map</b>: height, zoom, start location, map style, markers.</li>'
      . '<li><b>TJ Event Grid</b>: columns per device, number of events, events per page, order, what each card shows, button wording, picture shape, colours and fonts.</li></ul>'
      . '<p>Events, prices, tickets and orders are still managed in the Organizer and Admin dashboards. The widgets only decide how they look.</p>';

    echo '<h2>Home page</h2>';
    if (!$id) { echo '<p>No home page is set in <a href="' . esc_url(admin_url('options-reading.php')) . '">Settings → Reading</a>.</p></div>'; return; }
    $edit = admin_url('post.php?post=' . $id . '&action=elementor');
    echo '<p>Home page: <b>' . esc_html(get_the_title($id)) . '</b> (ID ' . (int) $id . ') · <a href="' . esc_url($edit) . '">Edit with Elementor</a> · <a href="' . esc_url(get_permalink($id)) . '" target="_blank">View</a></p>';
    if ($built) echo '<p>✅ Built with the Ticket Junkies widgets on ' . esc_html(wp_date(get_option('date_format'), strtotime((string) (json_decode((string) get_post_meta($id, self::BACKUP, true), true)['at'] ?? 'now')))) . '. The hero heading, subtitle, background and buttons are normal Elementor widgets in the <b>Hero Section</b> container.</p>';
    else echo '<p>Rebuild the home page from Elementor containers: <b>Clock &amp; weather</b>, <b>Hero Section</b> (Heading, Text Editor, Event search, Buttons), <b>Category navigation</b>, <b>Event map &amp; calendar</b>, <b>Event listings</b>, <b>Ticket Generator</b> and <b>More events, venues &amp; cities</b>. The page looks the same as now; every part becomes editable in Elementor. The current page is saved first so you can undo.</p>';
    echo '<form method="post" action="' . esc_url(admin_url('admin-post.php')) . '" style="display:flex;gap:8px;flex-wrap:wrap">';
    wp_nonce_field('tjew_home');
    echo '<input type="hidden" name="action" value="tjew_home" />';
    if ($built) echo '<button class="button" name="tjew_do" value="build" onclick="return confirm(\'Build the home page again from scratch? Changes you made to it in Elementor are replaced (the original page stays saved for Undo).\')">Rebuild again</button>';
    else echo '<button class="button button-primary" name="tjew_do" value="build">Rebuild the home page with Elementor widgets</button>';
    if ($backup) echo '<button class="button" name="tjew_do" value="undo" onclick="return confirm(\'Put the home page back the way it was before it was rebuilt? Changes made in Elementor since then are lost.\')">Undo: put the old home page back</button>';
    echo '</form></div>';
  }
}
