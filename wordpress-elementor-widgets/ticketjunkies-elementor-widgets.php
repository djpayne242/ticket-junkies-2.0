<?php
/**
 * Plugin Name:       Ticket Junkies Elementor Widgets
 * Plugin URI:        https://github.com/djpayne242/ticket-junkies-2.0
 * Description:       Elementor widgets for the Ticket Junkies home page (Hero Section, Event Search, Weather, Category Filters, Live Event Map, Event Grid) with real Content and Style settings, and a one-click rebuild of the home page from native Elementor containers. Uses the TicketJunkies plugin's live event data, search, maps and checkout; it stores no event data of its own.
 * Version:           2.0.101
 * Requires at least: 6.0
 * Requires PHP:      7.4
 * Author:            TicketJunkies
 * License:           GPL-2.0-or-later
 * Text Domain:       tjew
 * Elementor tested up to: 4.4
 */
if (!defined('ABSPATH')) exit;

define('TJEW_VERSION', '2.0.101');
define('TJEW_FILE', __FILE__);
define('TJEW_DIR', plugin_dir_path(__FILE__));
define('TJEW_URL', plugin_dir_url(__FILE__));
const TJEW_CATEGORY = 'ticket-junkies';

/** Both the TicketJunkies plugin (events, tickets, checkout) and Elementor must be active. */
function tjew_ready() { return class_exists('TJ_Frontend') && did_action('elementor/loaded'); }

add_action('plugins_loaded', function () {
  require_once TJEW_DIR . 'includes/class-tjew-home.php';
  TJEW_Home::init();
  if (!did_action('elementor/loaded') || !class_exists('TJ_Frontend')) {
    add_action('admin_notices', function () {
      if (!current_user_can('activate_plugins')) return;
      $miss = [];
      if (!did_action('elementor/loaded')) $miss[] = 'Elementor';
      if (!class_exists('TJ_Frontend')) $miss[] = 'TicketJunkies';
      echo '<div class="notice notice-warning"><p><strong>Ticket Junkies Elementor Widgets</strong> needs these plugins to be active: ' . esc_html(implode(' and ', $miss)) . '.</p></div>';
    });
    return;
  }
  // "Ticket Junkies" group in the Elementor widget panel, listed first
  add_action('elementor/elements/categories_registered', function ($m) {
    $m->add_category(TJEW_CATEGORY, ['title' => 'Ticket Junkies', 'icon' => 'eicon-ticket']);
    try { // move it to the top of the panel
      $r = new ReflectionObject($m);
      if ($r->hasProperty('categories')) {
        $p = $r->getProperty('categories'); $p->setAccessible(true);
        $cats = $p->getValue($m);
        if (is_array($cats) && isset($cats[TJEW_CATEGORY])) { $mine = [TJEW_CATEGORY => $cats[TJEW_CATEGORY]]; unset($cats[TJEW_CATEGORY]); $p->setValue($m, $mine + $cats); }
      }
    } catch (Throwable $e) {}
  });
  add_action('elementor/widgets/register', function ($wm) {
    require_once TJEW_DIR . 'includes/class-tjew-widget.php';
    foreach (['hero', 'search', 'weather', 'categories', 'map', 'grid'] as $k) require_once TJEW_DIR . 'includes/widgets/' . $k . '.php';
    foreach (['TJEW_Hero', 'TJEW_Search', 'TJEW_Weather', 'TJEW_Categories', 'TJEW_Map', 'TJEW_Grid'] as $cls) $wm->register(new $cls());
  });
  // Look of the TJ Hero Section widget, and of the rebuilt home page (front end and the editor preview)
  add_action('wp_enqueue_scripts', function () { wp_enqueue_style('tjew', TJEW_URL . 'assets/tjew.css', [], TJEW_VERSION . '-' . filemtime(TJEW_DIR . 'assets/tjew.css')); }, 20);
  add_action('elementor/editor/after_enqueue_styles', function () { wp_enqueue_style('tjew-editor', TJEW_URL . 'assets/tjew-editor.css', [], TJEW_VERSION); });
}, 20);

add_filter('plugin_action_links_' . plugin_basename(__FILE__), function ($links) {
  array_unshift($links, '<a href="' . esc_url(admin_url('admin.php?page=tjew')) . '">Home page &amp; widgets</a>');
  return $links;
});
