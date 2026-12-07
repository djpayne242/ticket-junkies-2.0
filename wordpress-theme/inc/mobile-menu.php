<?php
/* ===========================================================================
   Mobile menu (v2.0.60)
   - Appearance → Menus: "Mobile menu" and "Mobile menu (logged-in visitors)"
     are their own menus, separate from the desktop header menu.
   - Appearance → Customize → TicketJunkies Theme → Mobile menu: style, which
     menu, account links, colours, text size, logo, day/night switch, social
     icons, button label and the screen width where it takes over.
   Works with the TicketJunkies app header (plugin on) and the theme header.
   =========================================================================== */
if (!defined('ABSPATH')) exit;

add_action('after_setup_theme', function () {
  register_nav_menus([
    'mobile' => __('Mobile menu', 'ticketjunkies-theme'),
    'mobile_in' => __('Mobile menu (logged-in visitors)', 'ticketjunkies-theme'),
  ]);
}, 20);

function tjt_mm_styles() {
  return [
    'right' => __('Slide-in panel from the right', 'ticketjunkies-theme'),
    'left' => __('Slide-in panel from the left', 'ticketjunkies-theme'),
    'full' => __('Full screen', 'ticketjunkies-theme'),
    'drop' => __('Drop-down under the header', 'ticketjunkies-theme'),
    'off' => __('Classic TicketJunkies menu (no custom mobile menu)', 'ticketjunkies-theme'),
  ];
}
function tjt_mm_sources() {
  return [
    'mobile' => __('Mobile menu (Appearance → Menus → "Mobile menu")', 'ticketjunkies-theme'),
    'primary' => __('Same as the desktop header menu', 'ticketjunkies-theme'),
    'none' => __('No menu links (account links only)', 'ticketjunkies-theme'),
  ];
}
function tjt_mm_accounts() {
  return [
    'top' => __('Above my menu links', 'ticketjunkies-theme'),
    'bottom' => __('Below my menu links', 'ticketjunkies-theme'),
    'hide' => __('Hide them', 'ticketjunkies-theme'),
  ];
}
function tjt_mm_pick($v, $list, $def) { return isset($list[$v]) ? $v : $def; }
function tjt_mm($k) {
  $d = ['style' => 'right', 'menu' => 'mobile', 'account' => 'top', 'breakpoint' => 1000, 'font' => 17, 'logo' => true, 'mode' => true, 'social' => true, 'label' => ''];
  $v = get_theme_mod('tjt_mm_' . $k, $d[$k]);
  if ($k === 'style') return tjt_mm_pick($v, tjt_mm_styles(), 'right');
  if ($k === 'menu') return tjt_mm_pick($v, tjt_mm_sources(), 'mobile');
  if ($k === 'account') return tjt_mm_pick($v, tjt_mm_accounts(), 'top');
  if ($k === 'breakpoint') return max(480, min(1400, (int) $v ?: 1000));
  if ($k === 'font') return max(14, min(26, (int) $v ?: 17));
  if ($k === 'label') return trim((string) $v);
  return (bool) $v;
}

add_action('customize_register', function ($wp) {
  $wp->add_section('tjt_mobile_menu', ['title' => __('Mobile menu', 'ticketjunkies-theme'), 'panel' => 'tjt', 'priority' => 6,
    'description' => __('The menu that opens from the ☰ button on phones and tablets. Build its links in Appearance → Menus: create a menu and tick "Mobile menu" (and, if you like, a second one for "Mobile menu (logged-in visitors)"). Tip: give a menu item the CSS class tjt-cta to show it as a button.', 'ticketjunkies-theme')]);
  $sel = function ($id, $label, $choices, $def, $desc = '') use ($wp) {
    $wp->add_setting('tjt_mm_' . $id, ['default' => $def, 'sanitize_callback' => function ($v) use ($choices, $def) { return isset($choices[$v]) ? $v : $def; }]);
    $wp->add_control('tjt_mm_' . $id, ['label' => $label, 'section' => 'tjt_mobile_menu', 'type' => 'select', 'choices' => $choices, 'description' => $desc]);
  };
  $chk = function ($id, $label, $def) use ($wp) {
    $wp->add_setting('tjt_mm_' . $id, ['default' => $def, 'sanitize_callback' => 'wp_validate_boolean']);
    $wp->add_control('tjt_mm_' . $id, ['label' => $label, 'section' => 'tjt_mobile_menu', 'type' => 'checkbox']);
  };
  $sel('style', __('Menu style', 'ticketjunkies-theme'), tjt_mm_styles(), 'right');
  $sel('menu', __('Menu links', 'ticketjunkies-theme'), tjt_mm_sources(), 'mobile',
    __('Logged-in visitors see "Mobile menu (logged-in visitors)" instead when you have set one up.', 'ticketjunkies-theme'));
  $sel('account', __('TicketJunkies account links (Log in, Sign up, My Tickets, My Events, Admin Panel, Log out)', 'ticketjunkies-theme'), tjt_mm_accounts(), 'top');
  $chk('logo', __('Show the logo at the top of the menu', 'ticketjunkies-theme'), true);
  $chk('mode', __('Show the day / night / auto switch in the menu', 'ticketjunkies-theme'), true);
  $chk('social', __('Show the social media icons (set in Footer → Follow us)', 'ticketjunkies-theme'), true);
  $wp->add_setting('tjt_mm_label', ['default' => '', 'sanitize_callback' => 'sanitize_text_field']);
  $wp->add_control('tjt_mm_label', ['label' => __('Menu button text', 'ticketjunkies-theme'), 'section' => 'tjt_mobile_menu', 'type' => 'text',
    'description' => __('Shown next to ☰, e.g. "Menu". Empty = icon only.', 'ticketjunkies-theme'), 'input_attrs' => ['maxlength' => 14]]);
  $wp->add_setting('tjt_mm_font', ['default' => 17, 'sanitize_callback' => 'absint']);
  $wp->add_control('tjt_mm_font', ['label' => __('Text size (px)', 'ticketjunkies-theme'), 'section' => 'tjt_mobile_menu', 'type' => 'number', 'input_attrs' => ['min' => 14, 'max' => 26]]);
  $wp->add_setting('tjt_mm_breakpoint', ['default' => 1000, 'sanitize_callback' => 'absint']);
  $wp->add_control('tjt_mm_breakpoint', ['label' => __('Use the mobile menu on screens up to (px wide)', 'ticketjunkies-theme'), 'section' => 'tjt_mobile_menu', 'type' => 'number',
    'description' => __('1000 = phones and tablets. Wider screens keep the normal header links.', 'ticketjunkies-theme'), 'input_attrs' => ['min' => 480, 'max' => 1400, 'step' => 10]]);
  foreach ([
    'bg' => __('Menu background', 'ticketjunkies-theme'),
    'text' => __('Menu text', 'ticketjunkies-theme'),
    'accent' => __('Highlight (current page, buttons)', 'ticketjunkies-theme'),
  ] as $id => $label) {
    $wp->add_setting('tjt_mm_' . $id, ['default' => '', 'sanitize_callback' => 'sanitize_hex_color']);
    $wp->add_control(new WP_Customize_Color_Control($wp, 'tjt_mm_' . $id, ['label' => $label, 'section' => 'tjt_mobile_menu',
      'description' => $id === 'bg' ? __('Empty = follows day / night mode.', 'ticketjunkies-theme') : '']));
  }
}, 40);

/** The links for this visitor: their WordPress menu (logged-in version first when set). */
/** "Add to Home Screen" card (needs the TicketJunkies plugin, which does the install / shows the iPhone steps) */
function tjt_mm_install_html() {
  if (!defined('TJ_URL') || !apply_filters('tj_pwa', true)) return '';
  return '<button type="button" class="tjt-plain tjt-mm-install" data-install="main">'
    . '<img src="' . esc_url(TJ_URL . 'assets/img/icon-192.png') . '" alt="" width="44" height="44" />'
    . '<span><strong>' . esc_html__('Add to Home Screen', 'ticketjunkies-theme') . '</strong>'
    . '<small>' . esc_html__('Open TicketJunkies like an app, one tap away', 'ticketjunkies-theme') . '</small></span></button>';
}
function tjt_mm_links_html() {
  $src = tjt_mm('menu');
  if ($src === 'none') return '';
  $locs = [];
  if ($src === 'mobile') { if (is_user_logged_in()) $locs[] = 'mobile_in'; $locs[] = 'mobile'; }
  else $locs[] = 'primary';
  foreach ($locs as $loc) {
    if (!has_nav_menu($loc)) continue;
    $html = wp_nav_menu(['theme_location' => $loc, 'container' => false, 'menu_class' => 'tjt-mm-list', 'depth' => 3, 'fallback_cb' => false, 'echo' => false]);
    if ($html) return $html;
  }
  return '';
}

add_action('wp_footer', function () {
  if (tjt_mm('style') === 'off') return;
  if (function_exists('tjt_header_mode') && in_array(tjt_header_mode('header'), ['none', 'elementor'], true)) return;
  if (class_exists('TJ_Frontend') && method_exists('TJ_Frontend', 'is_editor') && TJ_Frontend::is_editor()) return;
  $links = tjt_mm_links_html();
  $acct = tjt_mm('account');
  $social = '';
  if (tjt_mm('social') && function_exists('tjt_social_networks')) {
    foreach (tjt_social_networks() as $k => $n) {
      $u = tjt_social_url($k, get_theme_mod('tjt_social_' . $k, ''));
      if ($u !== '') $social .= '<a href="' . esc_url($u) . '" target="_blank" rel="noopener me" aria-label="' . esc_attr($n[0]) . '" title="' . esc_attr($n[0]) . '">' . $n[2] . '</a>';
    }
  }
  $logo = function_exists('tjt_logo_url') ? tjt_logo_url() : '';
  // colours and size
  $css = '#tjtMM{--mm-font:' . tjt_mm('font') . 'px;';
  foreach (['bg' => '--mm-bg', 'text' => '--mm-ink', 'accent' => '--mm-accent'] as $k => $var) { $c = sanitize_hex_color(get_theme_mod('tjt_mm_' . $k, '')); if ($c) $css .= $var . ':' . $c . ';'; }
  $css .= '}';
  echo '<style id="tjt-mm-css">' . wp_strip_all_tags($css) . '</style>';
  echo '<div class="tjt-mm tjt-mm-' . esc_attr(tjt_mm('style')) . '" id="tjtMM" data-bp="' . (int) tjt_mm('breakpoint') . '" data-account="' . esc_attr($acct) . '" data-label="' . esc_attr(tjt_mm('label')) . '" hidden>'
    . '<div class="tjt-mm-shade" data-mm-close></div>'
    . '<nav class="tjt-mm-panel" role="dialog" aria-modal="true" aria-label="' . esc_attr__('Menu', 'ticketjunkies-theme') . '" tabindex="-1">'
    . '<div class="tjt-mm-top">' . (tjt_mm('logo') && $logo ? '<a class="tjt-mm-logo" href="' . esc_url(home_url('/')) . '"><img src="' . esc_url($logo) . '" alt="' . esc_attr(get_bloginfo('name')) . '" /></a>' : '<span></span>')
    . '<button type="button" class="tjt-plain tjt-mm-x" data-mm-close aria-label="' . esc_attr__('Close menu', 'ticketjunkies-theme') . '">✕</button></div>'
    . '<div class="tjt-mm-body">'
    . ($acct === 'top' ? '<div class="tjt-mm-acct" data-mm-acct></div>' : '')
    . ($links ? '<div class="tjt-mm-links">' . $links . '</div>' : '')
    . ($acct === 'bottom' ? '<div class="tjt-mm-acct" data-mm-acct></div>' : '')
    . tjt_mm_install_html()
    . '</div>'
    . '<div class="tjt-mm-foot">'
    . (tjt_mm('mode') ? '<div class="tjt-mm-mode" role="group" aria-label="' . esc_attr__('Colour theme', 'ticketjunkies-theme') . '">'
        . '<button type="button" class="tjt-plain" data-theme-set="light">☀️ ' . esc_html__('Day', 'ticketjunkies-theme') . '</button>'
        . '<button type="button" class="tjt-plain" data-theme-set="dark">🌙 ' . esc_html__('Night', 'ticketjunkies-theme') . '</button>'
        . '<button type="button" class="tjt-plain" data-theme-set="auto">🖥️ ' . esc_html__('Auto', 'ticketjunkies-theme') . '</button></div>' : '')
    . ($social ? '<div class="tjt-mm-social">' . $social . '</div>' : '')
    . '</div></nav></div>' . "\n";
}, 30);
