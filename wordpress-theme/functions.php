<?php
/**
 * TicketJunkies theme.
 *
 * Don't edit this file: theme updates replace it. Put your changes in the "TicketJunkies Child" theme,
 * or use Appearance → Customize → TicketJunkies Theme (colours, fonts, header, footer).
 */
if (!defined('ABSPATH')) exit;

define('TJT_VERSION', wp_get_theme(get_template())->get('Version'));
define('TJT_DIR', get_template_directory());
define('TJT_URI', get_template_directory_uri());

require TJT_DIR . '/inc/customizer.php';
require TJT_DIR . '/inc/mobile-menu.php';
require TJT_DIR . '/inc/footer-pro.php';
require TJT_DIR . '/inc/updater.php';

/* ------------------------------------------------------------------ setup */
add_action('after_setup_theme', function () {
  load_theme_textdomain('ticketjunkies-theme', TJT_DIR . '/languages');
  add_theme_support('title-tag');
  add_theme_support('post-thumbnails');
  add_theme_support('automatic-feed-links');
  add_theme_support('custom-logo', ['height' => 80, 'width' => 320, 'flex-height' => true, 'flex-width' => true]);
  add_theme_support('html5', ['search-form', 'comment-form', 'comment-list', 'gallery', 'caption', 'style', 'script', 'navigation-widgets']);
  add_theme_support('responsive-embeds');
  add_theme_support('align-wide');
  add_theme_support('wp-block-styles');
  add_theme_support('editor-styles');
  add_theme_support('customize-selective-refresh-widgets');
  // WooCommerce: checkout, cart and account pages use this theme's layout and colours
  add_theme_support('woocommerce');
  register_nav_menus([
    'primary' => __('Header menu', 'ticketjunkies-theme'),
    'footer' => __('Footer menu', 'ticketjunkies-theme'),
  ]);
  $GLOBALS['content_width'] = 1180;
});

add_action('widgets_init', function () {
  for ($i = 1; $i <= 3; $i++) {
    register_sidebar([
      'name' => sprintf(__('Footer column %d', 'ticketjunkies-theme'), $i), 'id' => 'footer-' . $i,
      'before_widget' => '<section id="%1$s" class="widget %2$s">', 'after_widget' => '</section>',
      'before_title' => '<h3 class="widget-title">', 'after_title' => '</h3>',
    ]);
  }
});

/* Elementor Pro Theme Builder: your own Elementor header, footer, single and archive templates replace the theme's */
add_action('elementor/theme/register_locations', function ($manager) {
  if (method_exists($manager, 'register_all_core_location')) $manager->register_all_core_location();
});

/* ------------------------------------------------------------------ helpers */
/** True when the TicketJunkies plugin is active. */
function tjt_plugin_active() { return class_exists('TJ_Frontend'); }

/** True when an Elementor Pro Theme Builder template is assigned to this location ('header' / 'footer'). */
function tjt_elementor_location($location) {
  if (!did_action('elementor_pro/init') || !class_exists('\ElementorPro\Modules\ThemeBuilder\Module')) return false;
  try {
    $docs = \ElementorPro\Modules\ThemeBuilder\Module::instance()->get_conditions_manager()->get_documents_for_location($location);
    return !empty($docs);
  } catch (\Throwable $e) { return false; }
}

/**
 * Which header to show: 'theme' (the theme's header with your menu), 'plugin' (the TicketJunkies app header),
 * 'elementor' (an Elementor Pro header template) or 'none'.
 */
function tjt_header_mode($part = 'header') {
  if (tjt_elementor_location($part)) return 'elementor';
  $mode = get_theme_mod('tjt_' . $part, 'auto');
  // Footer: always the theme footer (Customize → TicketJunkies Theme → Footer), so the footer menu, copyright and sections you set are what shows
  if ($part === 'footer') return $mode === 'none' ? 'none' : 'theme';
  if ($mode === 'auto') return tjt_plugin_active() ? 'plugin' : 'theme';
  // With the TicketJunkies plugin on, the header is always the TicketJunkies header (logo, account menu, cart, day/night switch):
  // never the WordPress menu (no extra About link or second menu button).
  if ($part === 'header' && $mode === 'theme' && tjt_plugin_active()) return 'plugin';
  if ($mode === 'plugin' && !tjt_plugin_active()) return 'theme';
  return in_array($mode, ['theme', 'plugin', 'none'], true) ? $mode : 'theme';
}

/** Logo: the Customizer logo, else the TicketJunkies logo from the plugin settings, else the bundled logo. */
function tjt_logo_url() {
  $id = get_theme_mod('custom_logo');
  if ($id) { $src = wp_get_attachment_image_url($id, 'full'); if ($src) return $src; }
  if (tjt_plugin_active() && method_exists('TJ_Frontend', 'logo')) return TJ_Frontend::logo();
  return TJT_URI . '/assets/logo.png';
}

/** True when the current page is built with Elementor. */
function tjt_is_elementor_page($id = null) {
  $id = $id ? $id : get_the_ID();
  if (!$id || !did_action('elementor/loaded')) return false;
  try {
    $doc = \Elementor\Plugin::$instance->documents->get($id);
    return $doc && $doc->is_built_with_elementor();
  } catch (\Throwable $e) { return false; }
}

/* Only one header and one footer: when the theme (or Elementor, or "none") is chosen, the plugin's own is switched off. */
add_action('wp', function () {
  if (!tjt_plugin_active()) return;
  if (tjt_header_mode('header') !== 'plugin') remove_action('wp_body_open', ['TJ_Frontend', 'header'], 5);
  if (tjt_header_mode('footer') !== 'plugin') remove_action('wp_footer', ['TJ_Frontend', 'footer'], 0);
});

add_filter('body_class', function ($c) {
  $c[] = 'tjt';
  $c[] = 'tjt-header-' . tjt_header_mode('header');
  if (is_singular() && tjt_is_elementor_page()) $c[] = 'tjt-elementor';
  if (is_page_template('templates/full-width.php')) $c[] = 'tjt-full';
  return $c;
});

/* ------------------------------------------------------------------ styles & scripts */
add_action('wp_enqueue_scripts', function () {
  $fonts = tjt_google_fonts_url();
  if ($fonts) wp_enqueue_style('tjt-fonts', $fonts, [], null);
  // the file date is part of the version, so browsers fetch the new file right after an update
  $v = function ($f) { return TJT_VERSION . '-' . (int) @filemtime(TJT_DIR . $f); };
  wp_enqueue_style('tjt-style', get_template_directory_uri() . '/style.css', $fonts ? ['tjt-fonts'] : [], $v('/style.css'));
  if (class_exists('WooCommerce')) wp_enqueue_style('tjt-woocommerce', TJT_URI . '/assets/woocommerce.css', ['tjt-style'], $v('/assets/woocommerce.css'));
  wp_enqueue_script('tjt-theme', TJT_URI . '/assets/theme.js', [], $v('/assets/theme.js'), ['in_footer' => true, 'strategy' => 'defer']);
  if (is_singular() && comments_open() && get_option('thread_comments')) wp_enqueue_script('comment-reply');
});

/* Day/night mode before the page draws (the plugin does the same; this covers sites without it) */
add_action('wp_head', function () {
  if (tjt_plugin_active()) return;
  echo "<meta name=\"color-scheme\" content=\"light dark\" />\n<script>(function(){var p='auto';try{p=localStorage.getItem('tj_theme')||'auto'}catch(e){}var d=p==='dark'||(p==='auto'&&window.matchMedia&&matchMedia('(prefers-color-scheme: dark)').matches);document.documentElement.setAttribute('data-theme',d?'dark':'light');document.documentElement.setAttribute('data-theme-pref',p);})();</script>\n";
}, 1);

/* ------------------------------------------------------------------ template bits */
function tjt_mode_switch() {
  if (!get_theme_mod('tjt_mode_switch', true)) return;
  echo '<div class="tjt-mode" id="themeSwitch" role="group" aria-label="' . esc_attr__('Colour theme', 'ticketjunkies-theme') . '">'
    . '<button type="button" class="tjt-plain" data-theme-set="light" aria-label="' . esc_attr__('Light theme', 'ticketjunkies-theme') . '"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><circle cx="12" cy="12" r="4.2"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg></button>'
    . '<button type="button" class="tjt-plain" data-theme-set="dark" aria-label="' . esc_attr__('Dark theme', 'ticketjunkies-theme') . '"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M20.5 14.2A8.5 8.5 0 1 1 9.8 3.5a6.8 6.8 0 0 0 10.7 10.7z"/></svg></button>'
    . '<button type="button" class="tjt-plain" data-theme-set="auto" aria-label="' . esc_attr__('Automatic theme', 'ticketjunkies-theme') . '"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="8.5"/><path d="M12 3.5a8.5 8.5 0 0 1 0 17z" fill="currentColor"/></svg></button>'
    . '</div>';
}

function tjt_pagination() {
  $links = paginate_links(['type' => 'array', 'prev_text' => '←', 'next_text' => '→']);
  if ($links) echo '<nav class="tjt-pagination" aria-label="' . esc_attr__('Pages', 'ticketjunkies-theme') . '">' . implode('', $links) . '</nav>';
}

/* Header menu: mark items with the CSS class "tjt-cta" (Appearance → Menus → Screen Options → CSS Classes) to show them as an orange button. */

/* Pages built with Elementor's "Canvas" template (e.g. the home page) skip footer.php,
   so the footer is printed here instead. That way every page shows your footer. */
add_action('wp_footer', function () {
  if (!empty($GLOBALS['tjt_footer_done']) || tjt_header_mode('footer') !== 'theme') return;
  if (is_admin()) return;
  if (tjt_plugin_active() && method_exists('TJ_Frontend', 'is_editor') && TJ_Frontend::is_editor() && !is_singular()) return;
  $GLOBALS['tjt_footer_done'] = true;
  // v3.0.16: same footer as every other page (Customize → Footer design: "My Elementor template" when set)
  $tjt_el = function_exists('tjt_footer_template_html') ? tjt_footer_template_html() : '';
  if ($tjt_el !== '') echo '<div class="tjt-el-footer-wrap">' . $tjt_el . '</div>'; // phpcs:ignore -- Elementor output
  else get_template_part('template-parts/site-footer');
}, 0);

/* Back to top (v2.0.61): a round green button in the bottom-right corner that shows after scrolling down. */
add_action('wp_footer', function () {
  if (is_admin()) return;
  if (tjt_plugin_active() && method_exists('TJ_Frontend', 'is_editor') && TJ_Frontend::is_editor()) return;
  echo '<button type="button" id="tjTop" class="tj-top tjt-plain" aria-label="' . esc_attr__('Back to top', 'ticketjunkies-theme') . '" title="' . esc_attr__('Back to top', 'ticketjunkies-theme') . '" hidden>'
    . '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 19V5M5 12l7-7 7 7"/></svg></button>' . "\n";
}, 40);
