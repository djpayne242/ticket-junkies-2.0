<?php
if (!defined('ABSPATH')) exit;
get_header();
while (have_posts()) : the_post();
  if (tjt_is_elementor_page()) :
    // Built with Elementor (all TicketJunkies pages are): Elementor controls the whole layout
    the_content();
  else : ?>
    <div class="tjt-content">
      <div class="tjt-container">
        <?php if (get_theme_mod('tjt_page_titles', true)) : ?><h1 class="tjt-page-title"><?php the_title(); ?></h1><?php endif; ?>
        <div class="tjt-page-body">
          <?php the_content(); wp_link_pages(); ?>
        </div>
        <?php if (comments_open() || get_comments_number()) comments_template(); ?>
      </div>
    </div>
  <?php endif;
endwhile;
get_footer();
