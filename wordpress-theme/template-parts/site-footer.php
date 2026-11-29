<?php if (!defined('ABSPATH')) exit; ?>
<footer class="tjt-footer">
  <div class="tjt-container">
    <?php if (get_theme_mod('tjt_footer_widgets', false) && (is_active_sidebar('footer-1') || is_active_sidebar('footer-2') || is_active_sidebar('footer-3'))) : ?>
      <div class="tjt-footer-widgets">
        <?php for ($i = 1; $i <= 3; $i++) : ?>
          <div class="tjt-footer-col"><?php dynamic_sidebar('footer-' . $i); ?></div>
        <?php endfor; ?>
      </div>
    <?php endif; ?>
    <div class="tjt-footer-bottom">
      <a href="<?php echo esc_url(home_url('/')); ?>"><img src="<?php echo esc_url(tjt_logo_url()); ?>" alt="<?php echo esc_attr(get_bloginfo('name')); ?>" /></a>
      <?php if (has_nav_menu('footer')) : ?>
        <nav class="tjt-footer-menu" aria-label="<?php esc_attr_e('Footer menu', 'ticketjunkies-theme'); ?>">
          <?php wp_nav_menu(['theme_location' => 'footer', 'container' => false, 'depth' => 1, 'fallback_cb' => false]); ?>
        </nav>
      <?php endif; ?>
      <p class="tjt-copy" style="margin:0"><?php echo tjt_footer_copy(); // already escaped ?></p>
    </div>
  </div>
</footer>
