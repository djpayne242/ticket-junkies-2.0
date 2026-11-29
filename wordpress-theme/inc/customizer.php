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
  $t = get_theme_mod('tjt_footer_text', '');
  return $t !== '' ? esc_html($t) : '© ' . esc_html(wp_date('Y')) . ' ' . esc_html(get_bloginfo('name')) . '. ' . esc_html__('All rights reserved.', 'ticketjunkies-theme');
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
  $dark = sanitize_hex_color(get_theme_mod('tjt_bg_dark', ''));
  if ($dark) $css .= ':root[data-theme="dark"]{--tjt-bg:' . $dark . ';}';
  // plugin screens: same brand colours as the theme
  $plug = [];
  foreach (['tjt_primary' => '--orange', 'tjt_secondary' => '--blue', 'tjt_accent' => '--green'] as $mod => $var) { $c = sanitize_hex_color(get_theme_mod($mod, '')); if ($c) $plug[] = $var . ':' . $c; }
  if ($plug) $css .= '.tj-root,body.tj-page{' . implode(';', $plug) . '}';
  if ($dark) $css .= ':root[data-theme="dark"] .tj-root{--bg:' . $dark . ';}';
  echo '<style id="tjt-custom">' . wp_strip_all_tags($css) . "</style>\n";
}, 20);
