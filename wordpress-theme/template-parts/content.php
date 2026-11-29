<?php if (!defined('ABSPATH')) exit; ?>
<article id="post-<?php the_ID(); ?>" <?php post_class('tjt-entry'); ?>>
  <?php if (has_post_thumbnail()) : ?><a class="tjt-entry-thumb" href="<?php the_permalink(); ?>"><?php the_post_thumbnail('medium_large'); ?></a><?php endif; ?>
  <h2><a href="<?php the_permalink(); ?>"><?php the_title(); ?></a></h2>
  <div class="tjt-entry-meta"><?php echo esc_html(get_the_date()); ?></div>
  <?php the_excerpt(); ?>
  <a class="tjt-btn" href="<?php the_permalink(); ?>"><?php esc_html_e('Read more', 'ticketjunkies-theme'); ?></a>
</article>
