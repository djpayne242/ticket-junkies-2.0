<?php
if (!defined('ABSPATH')) exit;
get_header();
while (have_posts()) : the_post();
  if (tjt_is_elementor_page()) { the_content(); continue; }
  if (is_singular('post') && class_exists('TJ_Blog') && method_exists('TJ_Blog', 'single_page')) { ?>
  <div class="tjt-content"><div class="tjt-container"><?php TJ_Blog::single_page(); ?></div></div>
  <?php continue; } ?>
  <div class="tjt-content">
    <div class="tjt-container tjt-narrow">
      <article id="post-<?php the_ID(); ?>" <?php post_class('tjt-entry'); ?>>
        <?php if (has_post_thumbnail()) : ?><div class="tjt-entry-thumb"><?php the_post_thumbnail('large'); ?></div>
        <?php elseif (is_singular('post') && class_exists('TJ_Blog')) : ?><div class="tjt-post-art g<?php echo (int) (abs(crc32((string) get_the_ID())) % 4); ?>" aria-hidden="true"><span><?php echo esc_html(TJ_Blog::emoji(get_the_ID())); ?></span></div><?php endif; ?>
        <h1><?php the_title(); ?></h1>
        <div class="tjt-entry-meta"><?php echo esc_html(get_the_date()); ?><?php if (get_the_category_list()) echo ' · ' . get_the_category_list(', '); ?><?php if (is_singular('post') && class_exists('TJ_Blog')) echo ' · ' . esc_html(TJ_Blog::read_time(get_the_ID())); ?></div>
        <?php the_content(); wp_link_pages(); ?>
        <?php the_tags('<p class="tjt-entry-meta">', ', ', '</p>'); ?>
      </article>
      <?php the_post_navigation(['prev_text' => '← %title', 'next_text' => '%title →']); ?>
      <?php if (comments_open() || get_comments_number()) comments_template(); ?>
    </div>
  </div>
<?php endwhile;
get_footer();
