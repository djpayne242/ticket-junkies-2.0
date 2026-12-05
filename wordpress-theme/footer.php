<?php if (!defined('ABSPATH')) exit; ?>
</main>
<?php
$tjt_footer = tjt_header_mode('footer');
if ($tjt_footer === 'elementor') {
  elementor_theme_do_location('footer');
} elseif ($tjt_footer === 'theme') {
  $GLOBALS['tjt_footer_done'] = true;
  // Customize → Footer → Footer design: "My Elementor template"
  $tjt_el = function_exists('tjt_footer_template_html') ? tjt_footer_template_html() : '';
  if ($tjt_el !== '') echo '<div class="tjt-el-footer-wrap">' . $tjt_el . '</div>'; // phpcs:ignore -- Elementor output
  else get_template_part('template-parts/site-footer');
}
// 'plugin': the TicketJunkies plugin prints its footer here; 'none': no footer
wp_footer();
?>
</body>
</html>
