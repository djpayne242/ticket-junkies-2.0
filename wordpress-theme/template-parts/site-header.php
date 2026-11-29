<?php if (!defined('ABSPATH')) exit; ?>
<header class="tjt-header" id="tjtHeader">
  <div class="tjt-container topbar-inner">
    <a class="tjt-brand" href="<?php echo esc_url(home_url('/')); ?>" rel="home">
      <img src="<?php echo esc_url(tjt_logo_url()); ?>" alt="<?php echo esc_attr(get_bloginfo('name')); ?>" />
    </a>
    <?php if (has_nav_menu('primary')) : ?>
      <nav class="tjt-nav" id="tjtNav" aria-label="<?php esc_attr_e('Main menu', 'ticketjunkies-theme'); ?>">
        <?php wp_nav_menu(['theme_location' => 'primary', 'container' => false, 'depth' => 2, 'fallback_cb' => false]); ?>
      </nav>
    <?php endif; ?>
    <?php // The TicketJunkies plugin adds its cart button here, just before the day/night switch ?>
    <span class="tjt-push" aria-hidden="true"></span>
    <?php tjt_mode_switch(); ?>
    <?php if (has_nav_menu('primary')) : ?>
      <button type="button" class="tjt-menu-toggle tjt-plain" aria-controls="tjtNav" aria-expanded="false" aria-label="<?php esc_attr_e('Menu', 'ticketjunkies-theme'); ?>">☰</button>
    <?php endif; ?>
  </div>
</header>
