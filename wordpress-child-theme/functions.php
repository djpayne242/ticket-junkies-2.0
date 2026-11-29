<?php
/**
 * TicketJunkies Child: your own PHP changes go in this file.
 * The TicketJunkies theme loads first, then this file. Theme updates never replace it.
 *
 * To change a page layout: copy the file from the TicketJunkies theme folder
 * (for example page.php or template-parts/site-header.php) into this folder with the
 * same name, then edit the copy. WordPress uses your copy instead of the theme's.
 */
if (!defined('ABSPATH')) exit;

/* Load this child theme's style.css after the main theme's styles */
add_action('wp_enqueue_scripts', function () {
  wp_enqueue_style('tjt-child', get_stylesheet_uri(), ['tjt-style'], wp_get_theme()->get('Version') . '-' . (int) filemtime(get_stylesheet_directory() . '/style.css'));
}, 20);

/* ---------------------------------------------------------------------------
   YOUR CODE GOES BELOW. Examples (remove the // marks to use one):

   // Add a line of text under the header on every page
   // add_action('wp_body_open', function () { echo '<div style="text-align:center;padding:8px;background:#eb742a;color:#fff">🎉 Early bird tickets on sale now!</div>'; }, 20);

   // Change the footer text without the Customizer
   // add_filter('theme_mod_tjt_footer_text', function () { return 'Ticket Junkies · Nassau, Bahamas'; });
--------------------------------------------------------------------------- */
