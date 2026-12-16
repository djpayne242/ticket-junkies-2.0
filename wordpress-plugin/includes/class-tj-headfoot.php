<?php
/**
 * Header control (v2.0.84).
 * - The header links are a real WordPress menu: "TicketJunkies header menu" (Appearance → Menus or Customize → Menus).
 *   Each link has "Show to" (everyone, logged-out visitors, attendees, organizers & admins …) and "Look" (plain link or a
 *   coloured button). Both are kept in the link's CSS classes (tj-show-… / tj-look-…), so they work in both menu editors.
 * - Appearance → Customize → (TicketJunkies Theme →) Header: layout, sticky, height, logo size, colours for day and night,
 *   link font, button colours, cart / day-night switch / account name on or off, or use an Elementor template as the header.
 * - Starter Elementor templates "TicketJunkies Header" and "TicketJunkies Footer" (Templates → Saved Templates).
 */
if (!defined('ABSPATH')) exit;

class TJ_HeadFoot {
  const LOC = 'tj_header';
  public static $SHOW = ['all' => 'Everyone', 'guest' => 'Logged-out visitors', 'in' => 'Anyone logged in (incl. door staff)', 'user' => 'Attendees', 'org' => 'Organizers & admins', 'admin' => 'Admins only', 'staff' => 'Organizers, admins & door staff'];
  public static $LOOK = ['plain' => 'Plain link', 'orange' => 'Orange button', 'green' => 'Green box', 'blue' => 'Blue box', 'white' => 'White box'];

  public static function init() {
    add_action('after_setup_theme', function () { register_nav_menus([self::LOC => __('TicketJunkies header menu (top bar and ☰ menu)', 'ticketjunkies')]); }, 20);
    add_action('init', [__CLASS__, 'ensure_menu'], 30);
    add_action('init', [__CLASS__, 'home_link'], 31);
    add_action('init', [__CLASS__, 'home_green'], 32);
    add_action('admin_init', [__CLASS__, 'ensure_templates'], 30);
    add_action('customize_register', [__CLASS__, 'customize'], 40);
    add_action('wp_head', [__CLASS__, 'css'], 30);
    add_action('admin_enqueue_scripts', function ($hook) { if ($hook === 'nav-menus.php') self::enqueue_fields(); });
    add_action('customize_controls_enqueue_scripts', [__CLASS__, 'enqueue_fields']);
    add_action('admin_init', ['TJ_Frontend', 'split_home'], 31);
    add_action('admin_init', ['TJ_Frontend', 'add_sponsors_widget'], 32);
    add_action('admin_init', ['TJ_Frontend', 'remove_town_widget'], 33);
    add_action('admin_init', ['TJ_Frontend', 'elementor_audit_fix'], 32);
    add_action('init', function () { add_post_type_support('page', 'excerpt'); }); // Page Settings → Excerpt in Elementor and WordPress
    // Customize → Menus: the header links are drawn by the app, so reload the preview when the header menu changes
    add_action('customize_preview_init', function () {
      add_action('wp_footer', function () {
        echo "<script>(function(api){if(!api)return;var t=0;function chk(s){if(s&&/^(nav_menu_item|nav_menu|nav_menu_locations)\\[/.test(s.id||'')){clearTimeout(t);t=setTimeout(function(){api.preview.send('refresh');},500);}}api.bind('change',chk);api.bind('add',function(s){if(s)s.bind(function(){chk(s);});});})(window.wp&&wp.customize);</script>\n";
      }, 99);
    });
    if (!shortcode_exists('tj_year')) add_shortcode('tj_year', function () { return esc_html(wp_date('Y')); });
  }

  // ------------------------------------------------------------------ the header menu
  /** The links the header always had, as menu items: [label, url, show, look] */
  public static function default_items() {
    return [
      ['HOME', '#/', 'all', 'green'], ['Sell Tickets', '#/register?role=organizer', 'guest', 'plain'], ['Log In', '#/login', 'guest', 'plain'], ['Sign Up', '#/register', 'guest', 'orange'],
      ['⚙ Admin Panel', '#/admin', 'admin', 'blue'], ['📊 Organizer Dashboard', '#/dashboard', 'org', 'green'], ['📷 Ticket Scanner', '#/scan', 'staff', 'plain'], ['🧾 POS', '#/pos', 'org', 'plain'],
      ['+ Create Event', '#/create', 'org', 'orange'], ['🎟️ My Dashboard', '#/tickets', 'user', 'white'], ['🎟️ My Tickets', '#/tickets', 'org', 'white'],
      ['Your name', '#tj-who', 'in', 'plain'], ['Log Out', '#tj-logout', 'in', 'plain'],
    ];
  }
  public static function classes($show, $look) { return trim(($show !== 'all' ? 'tj-show-' . $show : '') . ' ' . ($look !== 'plain' ? 'tj-look-' . $look : '')); }
  /** Once: make the "TicketJunkies header" menu with today's links and put it in the header, so it can be edited straight away. */
  public static function ensure_menu() {
    if (get_option('tj_header_menu_v1')) return;
    if (!taxonomy_exists('nav_menu')) return;
    update_option('tj_header_menu_v1', 1, false);
    $loc = get_nav_menu_locations();
    if (!empty($loc[self::LOC]) && is_nav_menu($loc[self::LOC])) return;
    $name = 'TicketJunkies header';
    $menu = wp_get_nav_menu_object($name);
    $id = $menu ? (int) $menu->term_id : wp_create_nav_menu($name);
    if (!$id || is_wp_error($id)) return;
    if (!$menu || !wp_get_nav_menu_items($id)) {
      foreach (self::default_items() as $i => $d) {
        wp_update_nav_menu_item($id, 0, ['menu-item-title' => $d[0], 'menu-item-url' => $d[1], 'menu-item-type' => 'custom', 'menu-item-status' => 'publish', 'menu-item-position' => $i + 1, 'menu-item-classes' => self::classes($d[2], $d[3])]);
      }
    }
    $loc[self::LOC] = $id;
    set_theme_mod('nav_menu_locations', $loc);
  }
  /** Once (v2.0.87): the header menu's untouched "Browse Events" link becomes HOME in an orange box. */
  public static function home_link() {
    if (get_option('tj_header_home_v1') || !taxonomy_exists('nav_menu')) return;
    update_option('tj_header_home_v1', 1, false);
    $id = self::header_menu_id();
    $items = $id ? wp_get_nav_menu_items($id, ['update_post_term_cache' => false]) : [];
    foreach ((array) $items as $it) {
      if (trim(wp_strip_all_tags((string) $it->title)) !== 'Browse Events' || !in_array((string) $it->url, ['#/', '#'], true)) continue;
      $cls = array_values(array_filter((array) $it->classes, function ($c) { return $c !== '' && strpos((string) $c, 'tj-look-') !== 0; }));
      $cls[] = 'tj-look-orange';
      wp_update_post(['ID' => $it->ID, 'post_title' => 'HOME']);
      update_post_meta($it->ID, '_menu_item_classes', $cls);
    }
  }
  /** Once (v2.0.91): the header menu's HOME link (orange box) becomes a green box. Change it any time in Appearance → Menus. */
  public static function home_green() {
    if (get_option('tj_header_home_green_v1') || !taxonomy_exists('nav_menu')) return;
    update_option('tj_header_home_green_v1', 1, false);
    $id = self::header_menu_id();
    $items = $id ? wp_get_nav_menu_items($id, ['update_post_term_cache' => false]) : [];
    foreach ((array) $items as $it) {
      if (strtoupper(trim(wp_strip_all_tags((string) $it->title))) !== 'HOME' || !in_array((string) $it->url, ['#/', '#'], true)) continue;
      $cls = array_values(array_filter((array) $it->classes, function ($c) { return $c !== '' && strpos((string) $c, 'tj-look-') !== 0; }));
      $cls[] = 'tj-look-green';
      update_post_meta($it->ID, '_menu_item_classes', $cls);
    }
  }
  private static function item_meta($it) {
    $show = 'all'; $look = 'plain';
    foreach ((array) $it->classes as $c) {
      if (preg_match('/^tj-show-(\w+)$/', (string) $c, $m) && isset(self::$SHOW[$m[1]])) $show = $m[1];
      if (preg_match('/^tj-look-(\w+)$/', (string) $c, $m) && isset(self::$LOOK[$m[1]])) $look = $m[1];
    }
    return [$show, $look];
  }
  /** The header menu as a small list for the app (null = no menu in the header location: the built-in links show). */
  public static function nav_items() {
    $loc = get_nav_menu_locations();
    if (empty($loc[self::LOC])) return null;
    $items = wp_get_nav_menu_items($loc[self::LOC], ['update_post_term_cache' => false]);
    if (!is_array($items)) return null;
    $out = []; $kids = [];
    foreach ($items as $it) {
      list($show, $look) = self::item_meta($it);
      $x = ['t' => html_entity_decode(wp_strip_all_tags((string) $it->title), ENT_QUOTES, 'UTF-8'), 'u' => (string) $it->url, 'show' => $show, 'look' => $look, 'blank' => $it->target === '_blank'];
      if ((int) $it->menu_item_parent) $kids[(int) $it->menu_item_parent][] = $x;
      else $out[(int) $it->ID] = $x;
    }
    foreach ($kids as $pid => $list) if (isset($out[$pid])) $out[$pid]['kids'] = $list;
    return array_values($out);
  }
  public static function header_menu_id() { $loc = get_nav_menu_locations(); return !empty($loc[self::LOC]) ? (int) $loc[self::LOC] : 0; }
  public static function enqueue_fields() {
    wp_enqueue_script('tj-menu-fields', TJ_URL . 'assets/tj-menu-fields.js', ['jquery'], TJ_VERSION, true);
    wp_localize_script('tj-menu-fields', 'TJ_MENU_FIELDS', ['menu' => self::header_menu_id(), 'show' => self::$SHOW, 'look' => self::$LOOK]);
    wp_add_inline_style('wp-admin', '.tj-mf{margin:6px 0 10px;padding:8px 10px;border-left:3px solid #eb742a;background:#fff7ed}.tj-mf label{display:block;font-weight:600;margin:2px 0}.tj-mf select{width:100%;max-width:100%;margin-top:3px}.tj-mf small{display:block;color:#646970;margin-top:4px}');
  }

  // ------------------------------------------------------------------ Customizer
  public static function mods() {
    $b = function ($k, $d) { return (bool) get_theme_mod($k, $d); };
    $n = function ($k, $d, $min, $max) { $v = (int) get_theme_mod($k, $d); return $v >= $min && $v <= $max ? $v : $d; };
    $src = get_theme_mod('tj_hdr_source', 'tj');
    $lay = get_theme_mod('tj_hdr_layout', 'right');
    $fw = (string) get_theme_mod('tj_hdr_fw', '600');
    return [
      'source' => in_array($src, ['tj', 'template', 'none'], true) ? $src : 'tj', 'template' => (int) get_theme_mod('tj_hdr_template', 0),
      'layout' => in_array($lay, ['right', 'center', 'stacked'], true) ? $lay : 'right', 'sticky' => $b('tj_hdr_sticky', true), 'full' => $b('tj_hdr_full', false), 'shadow' => $b('tj_hdr_shadow', false),
      'height' => $n('tj_hdr_height', 70, 44, 160), 'logo' => $n('tj_hdr_logo_h', 40, 16, 140), 'logo_m' => $n('tj_hdr_logo_h_m', 36, 16, 100),
      'fs' => $n('tj_hdr_fs', 15, 11, 24), 'fw' => in_array($fw, ['400', '500', '600', '700', '800'], true) ? $fw : '600', 'upper' => $b('tj_hdr_upper', false),
      'cart' => $b('tj_hdr_cart', true), 'switch' => $b('tj_hdr_switch', true), 'who' => $b('tj_hdr_who', true),
    ];
  }
  public static function header_classes(array $m) {
    $c = [];
    if (!$m['cart']) $c[] = 'tj-hdr-nocart';
    if (!$m['switch']) $c[] = 'tj-hdr-noswitch';
    if (!$m['who']) $c[] = 'tj-hdr-nowho';
    if ($m['layout'] !== 'right') $c[] = 'tj-hdr-' . $m['layout'];
    if (!$m['sticky']) $c[] = 'tj-hdr-static';
    return $c;
  }
  public static function templates() {
    $list = ['0' => __('— Choose a template —', 'ticketjunkies')];
    if (!post_type_exists('elementor_library')) return $list;
    foreach (get_posts(['post_type' => 'elementor_library', 'post_status' => 'publish', 'numberposts' => 200, 'orderby' => 'title', 'order' => 'ASC']) as $p) $list[(string) $p->ID] = $p->post_title !== '' ? $p->post_title : '#' . $p->ID;
    return $list;
  }
  public static function customize($wp) {
    $panel = $wp->get_panel('tjt') ? 'tjt' : '';
    $sec = 'tj_header_sec';
    $wp->add_section($sec, ['title' => __('Header', 'ticketjunkies'), 'panel' => $panel, 'priority' => $panel ? 4 : 30,
      'description' => __('The bar across the top of every page. The links in it are the menu "TicketJunkies header": add, remove, rename and reorder them under Menus, and choose who sees each link and how it looks.', 'ticketjunkies')]);
    $p = 1;
    $add = function ($id, $default, $sanitize, array $control) use ($wp, $sec, &$p) {
      $wp->add_setting($id, ['default' => $default, 'sanitize_callback' => $sanitize]);
      $control['section'] = $sec; $control['priority'] = $p++;
      if (($control['type'] ?? '') === 'color') { unset($control['type']); $wp->add_control(new WP_Customize_Color_Control($wp, $id, $control)); }
      else $wp->add_control($id, $control);
    };
    $choice = function (array $list, $def) { return function ($v) use ($list, $def) { return isset($list[(string) $v]) ? (string) $v : $def; }; };
    $int = function ($min, $max, $def) { return function ($v) use ($min, $max, $def) { $v = (int) $v; return $v >= $min && $v <= $max ? $v : $def; }; };
    $hex = 'sanitize_hex_color';
    $bool = 'wp_validate_boolean';
    $heading = function ($id, $label, $desc = '') use ($wp, $sec, &$p) {
      $wp->add_setting($id, ['sanitize_callback' => '__return_empty_string']);
      $wp->add_control($id, ['section' => $sec, 'priority' => $p++, 'type' => 'hidden', 'label' => $label, 'description' => $desc]);
    };
    $heading('tj_hdr_h_menu', __('Menu links', 'ticketjunkies'), sprintf(__('<a href="%s">Edit the header links</a> (menu "TicketJunkies header"). Tip: each link has <b>Show to</b> and <b>Look</b> settings. Special links: <code>#tj-who</code> shows the person\'s name, <code>#tj-logout</code> is the Log Out button. Drag a link under another to make a dropdown.', 'ticketjunkies'),
      "javascript:(function(){var id=" . (int) self::header_menu_id() . ";var s=id&&wp.customize.section('nav_menu['+id+']');if(s){s.focus();}else{wp.customize.panel('nav_menus').focus();}})()"));
    $src = ['tj' => __('TicketJunkies header (set it up below)', 'ticketjunkies'), 'template' => __('My Elementor template', 'ticketjunkies'), 'none' => __('No header', 'ticketjunkies')];
    $add('tj_hdr_source', 'tj', $choice($src, 'tj'), ['label' => __('Header', 'ticketjunkies'), 'type' => 'select', 'choices' => $src,
      'description' => __('"My Elementor template": design the header in Elementor (Templates → Saved Templates → "TicketJunkies Header"). Put the <b>TJ Site Header</b> widget in it to keep the menu, cart and day/night switch.', 'ticketjunkies')]);
    $tpl = self::templates();
    $add('tj_hdr_template', '0', $choice($tpl, '0'), ['label' => __('Elementor template for the header', 'ticketjunkies'), 'type' => 'select', 'choices' => $tpl,
      'description' => self::edit_link('header'), 'active_callback' => function () { return get_theme_mod('tj_hdr_source', 'tj') === 'template'; }]);
    $tj = function () { return get_theme_mod('tj_hdr_source', 'tj') === 'tj'; };
    $lay = ['right' => __('Logo left, menu on the right', 'ticketjunkies'), 'center' => __('Logo left, menu in the middle', 'ticketjunkies'), 'stacked' => __('Logo on top in the middle, menu underneath', 'ticketjunkies')];
    $add('tj_hdr_layout', 'right', $choice($lay, 'right'), ['label' => __('Layout (computers)', 'ticketjunkies'), 'type' => 'select', 'choices' => $lay, 'active_callback' => $tj,
      'description' => __('Phones and tablets always use the ☰ menu (Mobile menu section).', 'ticketjunkies')]);
    $add('tj_hdr_sticky', true, $bool, ['label' => __('Stay at the top while scrolling', 'ticketjunkies'), 'type' => 'checkbox']);
    $add('tj_hdr_full', false, $bool, ['label' => __('Full width (no side margins on wide screens)', 'ticketjunkies'), 'type' => 'checkbox', 'active_callback' => $tj]);
    $add('tj_hdr_height', 70, $int(44, 160, 70), ['label' => __('Height on computers (px)', 'ticketjunkies'), 'type' => 'number', 'input_attrs' => ['min' => 44, 'max' => 160], 'active_callback' => $tj]);
    $add('tj_hdr_logo_h', 40, $int(16, 140, 40), ['label' => __('Logo height on computers (px)', 'ticketjunkies'), 'type' => 'number', 'input_attrs' => ['min' => 16, 'max' => 140], 'active_callback' => $tj,
      'description' => __('Change the logo itself in Site Identity.', 'ticketjunkies')]);
    $add('tj_hdr_logo_h_m', 36, $int(16, 100, 36), ['label' => __('Logo height on phones (px)', 'ticketjunkies'), 'type' => 'number', 'input_attrs' => ['min' => 16, 'max' => 100], 'active_callback' => $tj]);
    $add('tj_hdr_cart', true, $bool, ['label' => __('Show the cart button', 'ticketjunkies'), 'type' => 'checkbox', 'active_callback' => $tj]);
    $add('tj_hdr_switch', true, $bool, ['label' => __('Show the day / night / auto switch', 'ticketjunkies'), 'type' => 'checkbox', 'active_callback' => $tj]);
    $add('tj_hdr_who', true, $bool, ['label' => __('Show the person\'s name and role (when there is room)', 'ticketjunkies'), 'type' => 'checkbox', 'active_callback' => $tj]);
    $heading('tj_hdr_h_font', __('Link text', 'ticketjunkies'));
    $add('tj_hdr_fs', 15, $int(11, 24, 15), ['label' => __('Size (px)', 'ticketjunkies'), 'type' => 'number', 'input_attrs' => ['min' => 11, 'max' => 24], 'active_callback' => $tj]);
    $fw = ['400' => __('Normal', 'ticketjunkies'), '500' => __('Medium', 'ticketjunkies'), '600' => __('Semi-bold', 'ticketjunkies'), '700' => __('Bold', 'ticketjunkies'), '800' => __('Extra bold', 'ticketjunkies')];
    $add('tj_hdr_fw', '600', $choice($fw, '600'), ['label' => __('Weight', 'ticketjunkies'), 'type' => 'select', 'choices' => $fw, 'active_callback' => $tj]);
    $add('tj_hdr_upper', false, $bool, ['label' => __('CAPITAL LETTERS', 'ticketjunkies'), 'type' => 'checkbox', 'active_callback' => $tj]);
    $heading('tj_hdr_h_col', __('Colours', 'ticketjunkies'), __('Leave a colour empty to keep the original.', 'ticketjunkies'));
    // the theme's "Header background (day mode)" moves here and now colours the TicketJunkies header too
    $hb = $wp->get_control('tjt_header_bg');
    if ($hb) { $hb->section = $sec; $hb->priority = $p++; $hb->label = __('Background (day mode)', 'ticketjunkies'); $hb->active_callback = $tj; }
    foreach ([
      'tj_hdr_bg_dark' => __('Background (night mode)', 'ticketjunkies'), 'tj_hdr_link' => __('Links (day mode)', 'ticketjunkies'), 'tj_hdr_link_dark' => __('Links (night mode)', 'ticketjunkies'),
      'tj_hdr_hover' => __('Link when pointed at / current page', 'ticketjunkies'), 'tj_hdr_line' => __('Line under the header', 'ticketjunkies'),
      'tj_hdr_orange' => __('Orange buttons (Sign Up, + Create Event)', 'ticketjunkies'), 'tj_hdr_green' => __('Green boxes (My Events)', 'ticketjunkies'), 'tj_hdr_blue' => __('Blue boxes (Admin Panel)', 'ticketjunkies'),
    ] as $id => $label) $add($id, '', $hex, ['label' => $label, 'type' => 'color', 'active_callback' => $tj]);
    $add('tj_hdr_shadow', false, $bool, ['label' => __('Soft shadow under the header', 'ticketjunkies'), 'type' => 'checkbox', 'active_callback' => $tj]);
    // the theme's own header choices don't apply while the TicketJunkies header is used
    foreach (['tjt_header', 'tjt_mode_switch'] as $id) { $c = $wp->get_control($id); if ($c) $c->active_callback = '__return_false'; }
  }
  public static function edit_link($which) {
    $ids = get_option('tj_hf_templates', []);
    $id = is_array($ids) && !empty($ids[$which]) ? (int) $ids[$which] : 0;
    $txt = __('Pick any template from Templates → Saved Templates.', 'ticketjunkies');
    if ($id && get_post_status($id)) $txt .= ' ' . sprintf(__('Starter: <a href="%1$s" target="_blank">edit "%2$s" in Elementor</a>.', 'ticketjunkies'), esc_url(admin_url('post.php?post=' . $id . '&action=elementor')), esc_html(get_the_title($id)));
    return $txt;
  }

  /** The header settings as CSS (only the ones that were changed). */
  public static function css() {
    if (class_exists('TJ_Frontend') && TJ_Frontend::is_editor() && !is_singular()) return;
    $m = self::mods();
    $H = 'html body .tj-site-header';
    $day = 'html:not([data-theme="dark"]) body .tj-site-header';
    $night = 'html[data-theme="dark"] body .tj-site-header';
    $c = function ($k) { return sanitize_hex_color((string) get_theme_mod($k, '')); };
    $css = '';
    if ($v = $c('tjt_header_bg')) $css .= "$day .topbar{background:$v!important}";
    if ($v = $c('tj_hdr_bg_dark')) $css .= "$night .topbar{background:$v!important}";
    $links = ' .nav a:not(.btn),%1$s .nav button.link,%1$s .menu-btn,%1$s .cart-btn,%1$s .nav-dd-btn';
    if ($v = $c('tj_hdr_link')) $css .= $day . sprintf($links, $day) . "{color:$v!important}";
    if ($v = $c('tj_hdr_link_dark')) $css .= $night . sprintf($links, $night) . "{color:$v!important}";
    if ($v = $c('tj_hdr_hover')) $css .= "$H .nav a:not(.btn):hover,$H .nav a.active:not(.btn),$H .nav button.link:hover{color:$v!important}";
    if ($v = $c('tj_hdr_line')) $css .= "$H .topbar{border-bottom-color:$v!important}";
    if ($v = $c('tj_hdr_orange')) $css .= "$H .nav a.btn-primary{background:$v!important}";
    if ($v = $c('tj_hdr_green')) $css .= "$H .nav a.events-link{background:$v!important}";
    if ($v = $c('tj_hdr_blue')) $css .= "$H .nav a.admin-link{background:$v!important}";
    if ($m['shadow']) $css .= "$H .topbar{box-shadow:0 6px 24px rgba(0,0,0,.12)}";
    if ($m['full']) $css .= "$H .wrap{max-width:none!important}";
    if ($m['height'] !== 70) $css .= "@media (min-width:1001px){ $H .topbar-inner{height:{$m['height']}px!important;min-height:{$m['height']}px} }";
    if ($m['logo'] !== 40) $css .= "@media (min-width:1001px){ $H .brand img{height:{$m['logo']}px!important} }";
    if ($m['logo_m'] !== 36) $css .= "@media (max-width:1000px){ $H .brand img{height:{$m['logo_m']}px!important} }";
    $f = [];
    if ($m['fs'] !== 15) $f[] = 'font-size:' . $m['fs'] . 'px!important';
    if ($m['fw'] !== '600') $f[] = 'font-weight:' . $m['fw'] . '!important';
    if ($m['upper']) $f[] = 'text-transform:uppercase!important;letter-spacing:.4px';
    if ($f) $css .= "$H .nav a,$H .nav button.link{" . implode(';', $f) . '}';
    if ($css !== '') echo '<style id="tj-header-custom">' . wp_strip_all_tags($css) . "</style>\n";
  }

  // ------------------------------------------------------------------ starter Elementor templates
  private static function eid() { return substr(md5(uniqid('', true)), 0, 7); }
  /** Once: "TicketJunkies Header" and "TicketJunkies Footer" in Templates → Saved Templates (nothing changes until you pick them). */
  public static function ensure_templates() {
    if (get_option('tj_hf_templates_v1') || !post_type_exists('elementor_library') || !current_user_can('edit_posts')) return;
    update_option('tj_hf_templates_v1', 1, false);
    $ids = get_option('tj_hf_templates', []);
    if (!is_array($ids)) $ids = [];
    $make = function ($title, $data) {
      $id = wp_insert_post(['post_title' => $title, 'post_type' => 'elementor_library', 'post_status' => 'publish']);
      if (!$id || is_wp_error($id)) return 0;
      update_post_meta($id, '_elementor_edit_mode', 'builder');
      update_post_meta($id, '_elementor_template_type', 'page');
      update_post_meta($id, '_elementor_version', defined('ELEMENTOR_VERSION') ? ELEMENTOR_VERSION : '3.0.0');
      update_post_meta($id, '_elementor_data', wp_slash(wp_json_encode($data)));
      update_post_meta($id, '_wp_page_template', 'elementor_canvas');
      wp_set_object_terms($id, 'page', 'elementor_library_type');
      return (int) $id;
    };
    $c = function (array $els, array $s) { return ['id' => self::eid(), 'elType' => 'container', 'settings' => (object) $s, 'elements' => $els, 'isInner' => false]; };
    $w = function ($type, array $s) { return ['id' => self::eid(), 'elType' => 'widget', 'widgetType' => $type, 'settings' => (object) $s, 'elements' => []]; };
    $zero = ['unit' => 'px', 'top' => '0', 'right' => '0', 'bottom' => '0', 'left' => '0', 'isLinked' => true];
    if (empty($ids['header']) || !get_post_status($ids['header'])) {
      $ids['header'] = $make('TicketJunkies Header', [$c([$w('tj_site_header', [])], ['content_width' => 'full', 'padding' => $zero, 'margin' => $zero])]);
    }
    if (empty($ids['footer']) || !get_post_status($ids['footer'])) {
      $loc = get_nav_menu_locations();
      $logo = class_exists('TJ_Frontend') ? TJ_Frontend::logo() : '';
      $ids['footer'] = $make('TicketJunkies Footer', [$c([
        $w('image', ['image' => ['url' => $logo, 'id' => '', 'alt' => get_bloginfo('name') ?: 'TicketJunkies'], 'image_size' => 'full', 'height' => ['unit' => 'px', 'size' => 34], 'link_to' => 'custom', 'link' => ['url' => home_url('/'), 'is_external' => '', 'nofollow' => ''], '_css_classes' => 'tjt-footer-logo']),
        $w('wp-widget-nav_menu', ['wp' => ['title' => '', 'nav_menu' => !empty($loc['footer']) ? (string) $loc['footer'] : ''], '_css_classes' => 'tjt-footer-menu']),
        $w('text-editor', ['editor' => '<p class="tjt-copy">© [tj_year] ' . esc_html(get_bloginfo('name')) . '. All rights reserved.</p>']),
      ], ['content_width' => 'boxed', 'flex_direction' => 'row', 'flex_direction_mobile' => 'column', 'flex_justify_content' => 'space-between', 'flex_align_items' => 'center', 'flex_gap' => ['unit' => 'px', 'size' => 20, 'column' => '20', 'row' => '14'],
        'padding' => ['unit' => 'px', 'top' => '30', 'right' => '20', 'bottom' => '30', 'left' => '20', 'isLinked' => false], 'css_classes' => 'tjt-el-footer'])]);
    }
    update_option('tj_hf_templates', $ids, false);
  }
  /** An Elementor template's HTML ('' when Elementor is off or the template is gone). */
  public static function render_template($id) {
    $id = (int) $id;
    if (!$id || get_post_status($id) !== 'publish' || !class_exists('\Elementor\Plugin') || is_singular('elementor_library')) return '';
    return (string) \Elementor\Plugin::instance()->frontend->get_builder_content_for_display($id, true);
  }
}
