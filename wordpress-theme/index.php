<?php
/** Blog, archives and search results. */
if (!defined('ABSPATH')) exit;
get_header(); ?>
<div class="tjt-content">
  <div class="tjt-container">
    <?php if (is_home() && !is_front_page()) : ?>
      <h1 class="tjt-page-title"><?php single_post_title(); ?></h1>
    <?php elseif (is_search()) : ?>
      <h1 class="tjt-page-title"><?php printf(esc_html__('Search results for "%s"', 'ticketjunkies-theme'), esc_html(get_search_query())); ?></h1>
    <?php elseif (is_archive()) : ?>
      <h1 class="tjt-page-title"><?php the_archive_title(); ?></h1>
      <?php the_archive_description('<div class="tjt-entry-meta">', '</div>'); ?>
    <?php endif; ?>

    <?php if (have_posts()) : ?>
      <div class="tjt-grid">
        <?php while (have_posts()) : the_post(); get_template_part('template-parts/content'); endwhile; ?>
      </div>
      <?php tjt_pagination(); ?>
    <?php else : ?>
      <div class="tjt-entry tjt-404">
        <p><?php esc_html_e('Nothing found. Try another search.', 'ticketjunkies-theme'); ?></p>
        <?php get_search_form(); ?>
      </div>
    <?php endif; ?>
  </div>
</div>
<?php get_footer();
