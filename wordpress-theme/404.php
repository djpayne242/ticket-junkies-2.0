<?php
if (!defined('ABSPATH')) exit;
get_header(); ?>
<div class="tjt-content">
  <div class="tjt-container tjt-narrow">
    <div class="tjt-entry tjt-404">
      <div class="big">🎟️</div>
      <h1><?php esc_html_e('Page not found', 'ticketjunkies-theme'); ?></h1>
      <p class="tjt-entry-meta"><?php esc_html_e('This page has moved or no longer exists.', 'ticketjunkies-theme'); ?></p>
      <p><a class="tjt-btn" href="<?php echo esc_url(home_url('/')); ?>"><?php esc_html_e('Browse events', 'ticketjunkies-theme'); ?></a></p>
      <?php get_search_form(); ?>
    </div>
  </div>
</div>
<?php get_footer();
