<?php if (!defined('ABSPATH')) exit; ?><!doctype html>
<html <?php language_attributes(); ?>>
<head>
<meta charset="<?php bloginfo('charset'); ?>" />
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
<?php wp_head(); ?>
</head>
<body <?php body_class(); ?>>
<?php wp_body_open(); ?>
<a class="skip-link screen-reader-text" href="#content"><?php esc_html_e('Skip to content', 'ticketjunkies-theme'); ?></a>
<?php
$tjt_header = tjt_header_mode('header');
if ($tjt_header === 'elementor') {
  elementor_theme_do_location('header');
} elseif ($tjt_header === 'theme') {
  get_template_part('template-parts/site-header');
}
// 'plugin': the TicketJunkies plugin prints its header right after <body>; 'none': no header
?>
<main id="content" class="tjt-main">
