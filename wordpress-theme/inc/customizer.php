<?php
/**
 * Appearance → Customize → TicketJunkies Theme: header, footer, colours, fonts and layout.
 * Nothing here needs code: every option is saved by WordPress and survives theme updates.
 */
if (!defined('ABSPATH')) exit;

/** Fonts offered in the Customizer: label => [CSS stack, Google Fonts family or ''] */
function tjt_fonts() {
  return [
    'inter' => ['Inter', 'Inter, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif', 'Inter:wght@400;500;600;700;800'],
    'system' => ['System font (fastest)', 'system-ui, -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif', ''],
    'poppins' => ['Poppins', 'Poppins, system-ui, sans-serif', 'Poppins:wght@400;500;600;700;800'],
    'montserrat' => ['Montserrat', 'Montserrat, system-ui, sans-serif', 'Montserrat:wght@400;500;600;700;800'],
    'dm-sans' => ['DM Sans', '"DM Sans", system-ui, sans-serif', 'DM+Sans:wght@400;500;700'],
    'anton' => ['Anton (bold poster)', 'Anton, Impact, sans-serif', 'Anton'],
    'bebas' => ['Bebas Neue (poster)', '"Bebas Neue", Impact, sans-serif', 'Bebas+Neue'],
    'oswald' => ['Oswald', 'Oswald, Impact, sans-serif', 'Oswald:wght@400;600;700'],
  ];
}

/** Google Fonts stylesheet for the chosen fonts ('' when only system fonts are used). */
function tjt_google_fonts_url() {
  $f = tjt_fonts();
  $fam = [];
  foreach ([get_theme_mod('tjt_font', 'inter'), get_theme_mod('tjt_heading_font', 'inherit'), 'anton'] as $k) {
    if (isset($f[$k]) && $f[$k][2] !== '') $fam[$f[$k][2]] = true;
  }
  // The TicketJunkies plugin already loads Inter + Anton
  if (function_exists('tjt_plugin_active') && tjt_plugin_active()) { unset($fam[$f['inter'][2]], $fam[$f['anton'][2]]); }
  if (!$fam) return '';
  return 'https://fonts.googleapis.com/css2?family=' . implode('&family=', array_keys($fam)) . '&display=swap';
}

add_action('customize_register', function ($wp) {
  $wp->add_panel('tjt', ['title' => __('TicketJunkies Theme', 'ticketjunkies-theme'), 'priority' => 25,
    'description' => __('Your theme settings. They are kept when the theme updates. For code changes use the TicketJunkies Child theme.', 'ticketjunkies-theme')]);

  // ---- header & footer
  $wp->add_section('tjt_layout', ['title' => __('Header & footer', 'ticketjunkies-theme'), 'panel' => 'tjt']);
  $choices = [
    'auto' => __('Automatic (TicketJunkies header when the plugin is on)', 'ticketjunkies-theme'),
    'theme' => __('Theme header with my WordPress menu (only when the TicketJunkies plugin is off)', 'ticketjunkies-theme'),
    'plugin' => __('TicketJunkies app header (account menu, cart)', 'ticketjunkies-theme'),
    'none' => __('No header (I build it with Elementor)', 'ticketjunkies-theme'),
  ];
  $wp->add_setting('tjt_header', ['default' => 'auto', 'sanitize_callback' => 'tjt_sanitize_choice']);
  $wp->add_control('tjt_header', ['label' => __('Header', 'ticketjunkies-theme'), 'section' => 'tjt_layout', 'type' => 'select', 'choices' => $choices,
    'description' => __('An Elementor Pro header template always takes over when you have one.', 'ticketjunkies-theme')]);
  $wp->add_setting('tjt_footer', ['default' => 'auto', 'sanitize_callback' => 'tjt_sanitize_choice']);
  $wp->add_control('tjt_footer', ['label' => __('Footer', 'ticketjunkies-theme'), 'section' => 'tjt_layout', 'type' => 'select', 'choices' => [
    'auto' => __('Automatic (TicketJunkies footer when the plugin is on)', 'ticketjunkies-theme'),
    'theme' => __('Theme footer with widgets and my footer menu', 'ticketjunkies-theme'),
    'plugin' => __('TicketJunkies footer', 'ticketjunkies-theme'),
    'none' => __('No footer', 'ticketjunkies-theme'),
  ]]);
  $wp->add_setting('tjt_mode_switch', ['default' => true, 'sanitize_callback' => 'wp_validate_boolean']);
  $wp->add_control('tjt_mode_switch', ['label' => __('Show the day / night / auto switch in the theme header', 'ticketjunkies-theme'), 'section' => 'tjt_layout', 'type' => 'checkbox']);
  $wp->add_setting('tjt_footer_widgets', ['default' => false, 'sanitize_callback' => 'wp_validate_boolean']);
  $wp->add_control('tjt_footer_widgets', ['label' => __('Show widget columns in the theme footer (Appearance → Widgets)', 'ticketjunkies-theme'), 'section' => 'tjt_layout', 'type' => 'checkbox',
    'description' => __('Off = the small footer (logo, footer menu, copyright).', 'ticketjunkies-theme')]);
  $wp->add_setting('tjt_footer_text', ['default' => '', 'sanitize_callback' => 'sanitize_text_field', 'transport' => 'postMessage']);
  $wp->add_control('tjt_footer_text', ['label' => __('Footer text', 'ticketjunkies-theme'), 'section' => 'tjt_layout', 'type' => 'text',
    'description' => __('Empty = "© year Site name. All rights reserved."', 'ticketjunkies-theme')]);
  $wp->add_setting('tjt_page_titles', ['default' => true, 'sanitize_callback' => 'wp_validate_boolean']);
  $wp->add_control('tjt_page_titles', ['label' => __('Show the title on normal pages (pages built with Elementor never show it)', 'ticketjunkies-theme'), 'section' => 'tjt_layout', 'type' => 'checkbox']);
  $wp->add_setting('tjt_width', ['default' => 1180, 'sanitize_callback' => 'absint']);
  $wp->add_control('tjt_width', ['label' => __('Content width (px)', 'ticketjunkies-theme'), 'section' => 'tjt_layout', 'type' => 'number', 'input_attrs' => ['min' => 900, 'max' => 1920, 'step' => 10]]);

  // ---- colours
  $wp->add_section('tjt_colors', ['title' => __('Colours', 'ticketjunkies-theme'), 'panel' => 'tjt',
    'description' => __('Leave a colour empty to use Elementor\'s Global Colors (Elementor → Site Settings). Colours picked here also recolour the TicketJunkies ticket screens.', 'ticketjunkies-theme')]);
  foreach ([
    'tjt_primary' => [__('Buttons & highlights (orange)', 'ticketjunkies-theme')],
    'tjt_secondary' => [__('Links (blue)', 'ticketjunkies-theme')],
    'tjt_accent' => [__('Badges (green)', 'ticketjunkies-theme')],
    'tjt_bg' => [__('Page background (day mode)', 'ticketjunkies-theme')],
    'tjt_bg_dark' => [__('Page background (night mode)', 'ticketjunkies-theme')],
    'tjt_header_bg' => [__('Header background (day mode)', 'ticketjunkies-theme')],
    'tjt_footer_bg' => [__('Footer background (day mode)', 'ticketjunkies-theme')],
  ] as $id => $c) {
    $wp->add_setting($id, ['default' => '', 'sanitize_callback' => 'sanitize_hex_color']);
    $wp->add_control(new WP_Customize_Color_Control($wp, $id, ['label' => $c[0], 'section' => 'tjt_colors']));
  }

  // ---- fonts
  $wp->add_section('tjt_type', ['title' => __('Fonts', 'ticketjunkies-theme'), 'panel' => 'tjt']);
  $opts = []; foreach (tjt_fonts() as $k => $f) $opts[$k] = $f[0];
  $wp->add_setting('tjt_font', ['default' => 'inter', 'sanitize_callback' => 'tjt_sanitize_font']);
  $wp->add_control('tjt_font', ['label' => __('Text font', 'ticketjunkies-theme'), 'section' => 'tjt_type', 'type' => 'select', 'choices' => $opts]);
  $wp->add_setting('tjt_heading_font', ['default' => 'inherit', 'sanitize_callback' => 'tjt_sanitize_font']);
  $wp->add_control('tjt_heading_font', ['label' => __('Heading font', 'ticketjunkies-theme'), 'section' => 'tjt_type', 'type' => 'select', 'choices' => ['inherit' => __('Same as text', 'ticketjunkies-theme')] + $opts]);
  $wp->add_setting('tjt_radius', ['default' => 14, 'sanitize_callback' => 'absint']);
  $wp->add_control('tjt_radius', ['label' => __('Corner roundness (px)', 'ticketjunkies-theme'), 'section' => 'tjt_type', 'type' => 'number', 'input_attrs' => ['min' => 0, 'max' => 30]]);

  // live preview of the footer text
  if (isset($wp->selective_refresh)) {
    $wp->selective_refresh->add_partial('tjt_footer_text', ['selector' => '.tjt-copy', 'render_callback' => 'tjt_footer_copy']);
  }
});

function tjt_sanitize_choice($v) { return in_array($v, ['auto', 'theme', 'plugin', 'none'], true) ? $v : 'auto'; }
function tjt_sanitize_font($v) { return $v === 'inherit' || isset(tjt_fonts()[$v]) ? $v : 'inter'; }
function tjt_footer_copy() {
  $t = trim((string) get_theme_mod('tjt_footer_text', ''));
  $year = wp_date('Y');
  if ($t !== '') return esc_html(str_replace('{year}', $year, $t));
  // the footer text from TicketJunkies → Settings (plugin) still counts when the theme one is empty
  $ui = get_option('tj_ui', []);
  $p = is_array($ui) && !empty($ui['footer_text']) ? trim((string) $ui['footer_text']) : '';
  return '© ' . esc_html($year) . ' ' . ($p !== '' ? esc_html($p) : esc_html(get_bloginfo('name')) . '. ' . esc_html__('All rights reserved.', 'ticketjunkies-theme'));
}

/* The chosen settings as CSS variables (and the same brand colours for the TicketJunkies plugin screens) */
add_action('wp_head', function () {
  $f = tjt_fonts();
  $vars = [];
  $font = get_theme_mod('tjt_font', 'inter');
  if (isset($f[$font])) $vars['--tjt-font'] = $f[$font][1];
  $hf = get_theme_mod('tjt_heading_font', 'inherit');
  if ($hf !== 'inherit' && isset($f[$hf])) $vars['--tjt-heading-font'] = $f[$hf][1];
  $w = (int) get_theme_mod('tjt_width', 1180);
  if ($w >= 900 && $w <= 1920) $vars['--tjt-width'] = $w . 'px';
  $vars['--tjt-radius'] = min(30, (int) get_theme_mod('tjt_radius', 14)) . 'px';
  $map = ['tjt_primary' => '--tjt-primary', 'tjt_secondary' => '--tjt-secondary', 'tjt_accent' => '--tjt-accent', 'tjt_bg' => '--tjt-bg', 'tjt_header_bg' => '--tjt-header-bg', 'tjt_footer_bg' => '--tjt-footer-bg'];
  foreach ($map as $mod => $var) { $c = sanitize_hex_color(get_theme_mod($mod, '')); if ($c) $vars[$var] = $c; }
  $css = ':root{';
  foreach ($vars as $k => $v) $css .= $k . ':' . $v . ';';
  $css .= '}';
  // footer text stays readable on the footer colour you pick (dark text on a light footer, light text on a dark one)
  $fb = sanitize_hex_color(get_theme_mod('tjt_footer_bg', ''));
  if ($fb) {
    $h = ltrim($fb, '#'); if (strlen($h) === 3) $h = $h[0] . $h[0] . $h[1] . $h[1] . $h[2] . $h[2];
    $lum = (0.299 * hexdec(substr($h, 0, 2)) + 0.587 * hexdec(substr($h, 2, 2)) + 0.114 * hexdec(substr($h, 4, 2))) / 255;
    $css .= $lum > 0.6 ? ':root:not([data-theme="dark"]){--tjt-footer-ink:#12161f;--tjt-footer-muted:#4b5563;}' : '';
  }
  $dark = sanitize_hex_color(get_theme_mod('tjt_bg_dark', ''));
  if ($dark) $css .= ':root[data-theme="dark"]{--tjt-bg:' . $dark . ';}';
  // plugin screens: same brand colours as the theme
  $plug = [];
  foreach (['tjt_primary' => '--orange', 'tjt_secondary' => '--blue', 'tjt_accent' => '--green'] as $mod => $var) { $c = sanitize_hex_color(get_theme_mod($mod, '')); if ($c) $plug[] = $var . ':' . $c; }
  if ($plug) $css .= '.tj-root,body.tj-page{' . implode(';', $plug) . '}';
  if ($dark) $css .= ':root[data-theme="dark"] .tj-root{--bg:' . $dark . ';}';
  echo '<style id="tjt-custom">' . wp_strip_all_tags($css) . "</style>\n";
}, 20);

/* ===========================================================================
   Footer (v2.0.21): Appearance → Customize → TicketJunkies Theme → Footer
   Three sections (left / centre / right). Each one shows the logo, the footer
   menu (Appearance → Menus → "Footer menu"), the copyright line, your own text,
   or nothing. Works with the TicketJunkies plugin on or off.
   =========================================================================== */
function tjt_footer_parts() {
  return [
    'logo' => __('Logo', 'ticketjunkies-theme'),
    'menu' => __('Footer menu', 'ticketjunkies-theme'),
    'copyright' => __('Copyright', 'ticketjunkies-theme'),
    'text' => __('My own text (type it below)', 'ticketjunkies-theme'),
    'none' => __('Nothing', 'ticketjunkies-theme'),
  ];
}
function tjt_footer_defaults() { return ['left' => 'logo', 'center' => 'menu', 'right' => 'copyright']; }
function tjt_sanitize_footer_part($v) { return isset(tjt_footer_parts()[$v]) ? $v : 'none'; }

add_action('customize_register', function ($wp) {
  $wp->add_section('tjt_footer_sec', ['title' => __('Footer', 'ticketjunkies-theme'), 'panel' => 'tjt', 'priority' => 5,
    'description' => __('Your footer has three sections: left, centre and right. Pick what each one shows. On phones they stack in the middle.', 'ticketjunkies-theme')]);
  // the old Header & footer controls move here
  foreach (['tjt_footer', 'tjt_footer_widgets'] as $id) { $c = $wp->get_control($id); if ($c) $c->section = 'tjt_footer_sec'; }
  $fc = $wp->get_control('tjt_footer');
  if ($fc) {
    $fc->choices = ['auto' => __('Show my footer', 'ticketjunkies-theme'), 'none' => __('No footer (I build it with Elementor)', 'ticketjunkies-theme')];
    $fc->priority = 1;
  }
  $labels = ['left' => __('Left section', 'ticketjunkies-theme'), 'center' => __('Centre section', 'ticketjunkies-theme'), 'right' => __('Right section', 'ticketjunkies-theme')];
  $p = 10;
  foreach (tjt_footer_defaults() as $pos => $def) {
    $wp->add_setting('tjt_footer_' . $pos, ['default' => $def, 'sanitize_callback' => 'tjt_sanitize_footer_part', 'transport' => 'postMessage']);
    $wp->add_control('tjt_footer_' . $pos, ['label' => $labels[$pos], 'section' => 'tjt_footer_sec', 'type' => 'select', 'choices' => tjt_footer_parts(), 'priority' => $p++]);
    $wp->add_setting('tjt_footer_' . $pos . '_text', ['default' => '', 'sanitize_callback' => 'wp_kses_post', 'transport' => 'postMessage']);
    $wp->add_control('tjt_footer_' . $pos . '_text', ['label' => sprintf(__('%s: my own text', 'ticketjunkies-theme'), $labels[$pos]), 'section' => 'tjt_footer_sec', 'type' => 'textarea', 'priority' => $p++,
      'description' => __('Shown when this section is set to "My own text". Links are allowed, e.g. <code>&lt;a href=&quot;tel:+12425551234&quot;&gt;Call us&lt;/a&gt;</code>', 'ticketjunkies-theme'),
      'active_callback' => function () use ($wp, $pos) { $s = $wp->get_setting('tjt_footer_' . $pos); return $s && $s->value() === 'text'; }]);
  }
  // copyright line
  $ft = $wp->get_control('tjt_footer_text');
  if ($ft) {
    $ft->section = 'tjt_footer_sec'; $ft->priority = 30;
    $ft->label = __('Copyright text', 'ticketjunkies-theme');
    $ft->description = __('Type {year} for the current year, e.g. "© {year} Ticket Junkies · Nassau, Bahamas". Leave empty for "© year Site name. All rights reserved."', 'ticketjunkies-theme');
  }
  // the footer menu: straight to the menu editor
  $wp->add_setting('tjt_footer_menu_help', ['sanitize_callback' => '__return_empty_string']);
  $wp->add_control('tjt_footer_menu_help', ['section' => 'tjt_footer_sec', 'type' => 'hidden', 'priority' => 40, 'label' => __('Footer menu', 'ticketjunkies-theme'),
    'description' => __('To add, remove or rename the footer links: <a href="javascript:wp.customize.panel(\'nav_menus\').focus()">Menus</a> → your footer menu (it must be ticked for "Footer menu" under Menu Locations). Then click Publish.', 'ticketjunkies-theme')]);
  $wc = $wp->get_control('tjt_footer_widgets'); if ($wc) $wc->priority = 50;
  // live preview: redraw the footer when any footer setting changes
  if (isset($wp->selective_refresh)) {
    $wp->selective_refresh->remove_partial('tjt_footer_text');
    $wp->selective_refresh->add_partial('tjt_footer', ['selector' => '.tjt-footer', 'container_inclusive' => true,
      'settings' => ['tjt_footer_left', 'tjt_footer_center', 'tjt_footer_right', 'tjt_footer_left_text', 'tjt_footer_center_text', 'tjt_footer_right_text', 'tjt_footer_text'],
      'render_callback' => function () { get_template_part('template-parts/site-footer'); }]);
  }
}, 20);

/** One footer section's HTML. */
function tjt_footer_part($pos) {
  $what = tjt_sanitize_footer_part(get_theme_mod('tjt_footer_' . $pos, tjt_footer_defaults()[$pos]));
  if ($what === 'logo') return '<a href="' . esc_url(home_url('/')) . '" class="tjt-footer-logo"><img src="' . esc_url(tjt_logo_url()) . '" alt="' . esc_attr(get_bloginfo('name')) . '" /></a>';
  if ($what === 'copyright') return '<p class="tjt-copy">' . tjt_footer_copy() . '</p>';
  if ($what === 'text') { $t = get_theme_mod('tjt_footer_' . $pos . '_text', ''); return $t !== '' ? '<div class="tjt-footer-text">' . wpautop(wp_kses_post($t)) . '</div>' : ''; }
  if ($what === 'menu') {
    $menu = has_nav_menu('footer')
      ? wp_nav_menu(['theme_location' => 'footer', 'container' => false, 'depth' => 1, 'fallback_cb' => false, 'echo' => false])
      : tjt_footer_default_links();
    return $menu ? '<nav class="tjt-footer-menu" aria-label="' . esc_attr__('Footer menu', 'ticketjunkies-theme') . '">' . $menu . '</nav>' : '';
  }
  return '';
}

/** The links the footer always had (used until a footer menu is set up). */
function tjt_footer_link_list() {
  if (!function_exists('tj_route_url')) return [];
  return [
    [__('Browse events', 'ticketjunkies-theme'), home_url('/')],
    [__('Sell tickets', 'ticketjunkies-theme'), tj_route_url('#/register?role=organizer')],
    [__('Create account', 'ticketjunkies-theme'), tj_route_url('#/register')],
  ];
}
function tjt_footer_default_links() {
  $l = tjt_footer_link_list();
  if (!$l) return '';
  $h = '<ul class="menu">';
  foreach ($l as $x) $h .= '<li><a href="' . esc_url($x[1]) . '">' . esc_html($x[0]) . '</a></li>';
  return $h . '</ul>';
}

/**
 * Once: turn the footer's built-in links into a real WordPress menu you can edit.
 * - No footer menu yet: a "Footer menu" is made with Browse events / Sell tickets / Create account and set as the footer menu.
 * - You already have a footer menu: those three links are added to the end of it (any link already there is skipped).
 */
add_action('admin_init', function () {
  if (get_option('tjt_footer_menu_v1') || !function_exists('tj_route_url') || !current_user_can('edit_theme_options')) return;
  update_option('tjt_footer_menu_v1', 1, false);
  $locs = get_nav_menu_locations();
  $menu_id = !empty($locs['footer']) && wp_get_nav_menu_object($locs['footer']) ? (int) $locs['footer'] : 0;
  if (!$menu_id) {
    $name = __('Footer menu', 'ticketjunkies-theme');
    $obj = wp_get_nav_menu_object($name);
    $menu_id = $obj ? (int) $obj->term_id : (int) wp_create_nav_menu($name);
    if (!$menu_id || is_wp_error($menu_id)) return;
    $locs['footer'] = $menu_id;
    set_theme_mod('nav_menu_locations', $locs);
  }
  $have = [];
  foreach ((array) wp_get_nav_menu_items($menu_id) as $it) { $have[untrailingslashit($it->url)] = 1; $have[strtolower(trim($it->title))] = 1; }
  foreach (tjt_footer_link_list() as $x) {
    if (isset($have[untrailingslashit($x[1])]) || isset($have[strtolower($x[0])])) continue;
    wp_update_nav_menu_item($menu_id, 0, ['menu-item-title' => $x[0], 'menu-item-url' => $x[1], 'menu-item-type' => 'custom', 'menu-item-status' => 'publish']);
  }
});

/* Customizer: show each section's "my own text" box as soon as "My own text" is picked */
add_action('customize_controls_enqueue_scripts', function () {
  wp_add_inline_script('customize-controls', "wp.customize.bind('ready',function(){['left','center','right'].forEach(function(p){wp.customize('tjt_footer_'+p,function(s){wp.customize.control('tjt_footer_'+p+'_text',function(c){var t=function(){c.active.set(s.get()==='text');};c.active.validate=function(){return s.get()==='text';};t();s.bind(t);});});});});");
});

/* ===========================================================================
   Social media (v2.0.24): Customize → TicketJunkies Theme → Footer → "Follow us"
   Centred above the footer menu. Each icon shows once you add its link
   (a full link, or just your @username).
   =========================================================================== */
function tjt_social_networks() {
  return [
    'facebook' => ['Facebook', 'https://www.facebook.com/', '<svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor" aria-hidden="true"><path d="M24 12.07C24 5.4 18.63 0 12 0S0 5.4 0 12.07C0 18.1 4.39 23.1 10.13 24v-8.44H7.08v-3.49h3.04V9.41c0-3.02 1.8-4.7 4.54-4.7 1.31 0 2.68.24 2.68.24v2.97h-1.5c-1.5 0-1.96.93-1.96 1.89v2.26h3.33l-.53 3.49h-2.8V24C19.62 23.1 24 18.1 24 12.07z"/></svg>'],
    'instagram' => ['Instagram', 'https://www.instagram.com/', '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="2" y="2" width="20" height="20" rx="5.5"/><circle cx="12" cy="12" r="4.3"/><circle cx="17.6" cy="6.4" r="1.2" fill="currentColor" stroke="none"/></svg>'],
    'x' => ['X (Twitter)', 'https://x.com/', '<svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true"><path d="M18.24 2.25h3.31l-7.23 8.26 8.5 11.24h-6.66l-5.21-6.82-5.97 6.82H1.67l7.73-8.84L1.25 2.25h6.83l4.71 6.23 5.45-6.23zm-1.16 17.52h1.83L7.08 4.13H5.12l11.96 15.64z"/></svg>'],
    'tiktok' => ['TikTok', 'https://www.tiktok.com/@', '<svg viewBox="0 0 24 24" width="19" height="19" fill="currentColor" aria-hidden="true"><path d="M16.6 5.82A4.28 4.28 0 0 1 15.54 3h-3.09v12.4a2.59 2.59 0 0 1-2.59 2.5 2.6 2.6 0 0 1-2.6-2.6 2.6 2.6 0 0 1 3.35-2.49V9.66a5.73 5.73 0 0 0-.75-.05 5.68 5.68 0 0 0-5.68 5.68A5.68 5.68 0 0 0 9.86 21a5.68 5.68 0 0 0 5.68-5.68V9.01a7.35 7.35 0 0 0 4.3 1.38V7.3a4.3 4.3 0 0 1-3.24-1.48z"/></svg>'],
  ];
}
/** A full link stays as it is; "@name" or "name" becomes the network's profile link. */
function tjt_social_url($net, $v) {
  $v = trim((string) $v);
  if ($v === '') return '';
  if (preg_match('~^https?://~i', $v)) return esc_url_raw($v);
  if (preg_match('~^(www\.)?[a-z0-9.-]+\.[a-z]{2,}/~i', $v)) return esc_url_raw('https://' . $v);
  $nets = tjt_social_networks();
  $h = preg_replace('~[^A-Za-z0-9._-]~', '', ltrim($v, '@'));
  return $h !== '' && isset($nets[$net]) ? esc_url_raw($nets[$net][1] . $h) : '';
}
function tjt_footer_social() {
  $links = '';
  foreach (tjt_social_networks() as $k => $n) {
    $u = tjt_social_url($k, get_theme_mod('tjt_social_' . $k, ''));
    if ($u === '') continue;
    $links .= '<a class="tjt-social-' . esc_attr($k) . '" href="' . esc_url($u) . '" target="_blank" rel="noopener me" aria-label="' . esc_attr(sprintf(__('Follow us on %s', 'ticketjunkies-theme'), $n[0])) . '" title="' . esc_attr($n[0]) . '">' . $n[2] . '</a>';
  }
  if ($links === '') {
    return is_customize_preview() ? '<div class="tjt-footer-social is-empty-preview"><span class="tjt-social-title">' . esc_html__('Add your Facebook, Instagram, X and TikTok links in Customize → TicketJunkies Theme → Footer', 'ticketjunkies-theme') . '</span></div>' : '';
  }
  $title = trim((string) get_theme_mod('tjt_social_title', __('Follow us', 'ticketjunkies-theme')));
  return '<div class="tjt-footer-social">' . ($title !== '' ? '<span class="tjt-social-title">' . esc_html($title) . '</span>' : '') . '<div class="tjt-social-icons">' . $links . '</div></div>';
}
add_action('customize_register', function ($wp) {
  $wp->add_setting('tjt_social_title', ['default' => __('Follow us', 'ticketjunkies-theme'), 'sanitize_callback' => 'sanitize_text_field', 'transport' => 'postMessage']);
  $wp->add_control('tjt_social_title', ['label' => __('Social media: title above the icons', 'ticketjunkies-theme'), 'section' => 'tjt_footer_sec', 'type' => 'text', 'priority' => 3,
    'description' => __('The icons sit in the middle of the footer, above the menu. Each one shows once you add its link below (a full link, or just your @username). Leave the title empty to show the icons only.', 'ticketjunkies-theme')]);
  $p = 4;
  foreach (tjt_social_networks() as $k => $n) {
    $wp->add_setting('tjt_social_' . $k, ['default' => '', 'sanitize_callback' => 'sanitize_text_field', 'transport' => 'postMessage']);
    $wp->add_control('tjt_social_' . $k, ['label' => $n[0], 'section' => 'tjt_footer_sec', 'type' => 'text', 'priority' => $p++,
      'input_attrs' => ['placeholder' => $n[1] . 'ticketjunkies']]);
  }
  if (isset($wp->selective_refresh)) {
    $part = $wp->selective_refresh->get_partial('tjt_footer');
    if ($part) $part->settings = array_merge($part->settings, ['tjt_social_title', 'tjt_social_facebook', 'tjt_social_instagram', 'tjt_social_x', 'tjt_social_tiktok']);
  }
}, 30);
