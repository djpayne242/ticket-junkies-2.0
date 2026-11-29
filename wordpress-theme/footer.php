<?php if (!defined('ABSPATH')) exit; ?>
</main>
<?php
$tjt_footer = tjt_header_mode('footer');
if ($tjt_footer === 'elementor') {
  elementor_theme_do_location('footer');
} elseif ($tjt_footer === 'theme') {
  $GLOBALS['tjt_footer_done'] = true;
  get_template_part('template-parts/site-footer');
}
// 'plugin': the TicketJunkies plugin prints its footer here; 'none': no footer
wp_footer();
?>
</body>
</html>
