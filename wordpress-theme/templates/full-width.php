<?php
/**
 * Template Name: TicketJunkies – Full width, no title
 * Template Post Type: page, post
 */
if (!defined('ABSPATH')) exit;
get_header();
while (have_posts()) : the_post();
  the_content();
endwhile;
get_footer();
