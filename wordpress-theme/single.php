<?php
if (!defined('ABSPATH')) exit;
get_header();
while (have_posts()) : the_post();
  if (tjt_is_elementor_page()) { the_content(); continue; } ?>
  <div class="tjt-content">
    <div class="tjt-container tjt-narrow">
      <article id="post-<?php the_ID(); ?>" <?php post_class('tjt-entry'); ?>>
        <?php if (has_post_thumbnail()) : ?><div class="tjt-entry-thumb"><?php the_post_thumbnail('large'); ?></div><?php endif; ?>
        <h1><?php the_title(); ?></h1>
        <div class="tjt-entry-meta"><?php echo esc_html(get_the_date()); ?><?php if (get_the_category_list()) echo ' · ' . get_the_category_list(', '); ?></div>
        <?php the_content(); wp_link_pages(); ?>
        <?php the_tags('<p class="tjt-entry-meta">', ', ', '</p>'); ?>
      </article>
      <?php the_post_navigation(['prev_text' => '← %title', 'next_text' => '%title →']); ?>
      <?php if (comments_open() || get_comments_number()) comments_template(); ?>
    </div>
  </div>
<?php endwhile;
get_footer();
