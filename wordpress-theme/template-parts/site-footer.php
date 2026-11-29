<?php if (!defined('ABSPATH')) exit;
// Appearance → Customize → TicketJunkies Theme → Footer: left / centre / right sections, copyright and footer menu.
$tjt_parts = ['left' => tjt_footer_part('left'), 'center' => tjt_footer_part('center'), 'right' => tjt_footer_part('right')];
?>
<footer class="tjt-footer">
  <div class="tjt-container">
    <?php if (get_theme_mod('tjt_footer_widgets', false) && (is_active_sidebar('footer-1') || is_active_sidebar('footer-2') || is_active_sidebar('footer-3'))) : ?>
      <div class="tjt-footer-widgets">
        <?php for ($i = 1; $i <= 3; $i++) : ?>
          <div class="tjt-footer-col"><?php dynamic_sidebar('footer-' . $i); ?></div>
        <?php endfor; ?>
      </div>
    <?php endif; ?>
    <?php echo tjt_footer_social(); // built and escaped in tjt_footer_social() ?>
    <div class="tjt-footer-bottom">
      <?php foreach ($tjt_parts as $tjt_pos => $tjt_html) : ?>
        <div class="tjt-footer-<?php echo esc_attr($tjt_pos); ?><?php echo $tjt_html === '' ? ' is-empty' : ''; ?>"><?php echo $tjt_html; // built and escaped in tjt_footer_part() ?></div>
      <?php endforeach; ?>
    </div>
  </div>
</footer>
