<?php
/* ===========================================================================
   Footer: advanced settings (v2.0.84)
   Appearance → Customize → TicketJunkies Theme → Footer → "Design" settings:
   use an Elementor template as the footer, colours for day and night, spacing,
   logo size, text size, full width and how it lines up on phones.
   =========================================================================== */
if (!defined('ABSPATH')) exit;

function tjt_el_templates() {
  $list = ['0' => __('— Choose a template —', 'ticketjunkies-theme')];
  if (!post_type_exists('elementor_library')) return $list;
  foreach (get_posts(['post_type' => 'elementor_library', 'post_status' => 'publish', 'numberposts' => 200, 'orderby' => 'title', 'order' => 'ASC']) as $p) $list[(string) $p->ID] = $p->post_title !== '' ? $p->post_title : '#' . $p->ID;
  return $list;
}

/** The chosen Elementor footer template's HTML ('' = use the normal footer). */
function tjt_footer_template_html() {
  if (get_theme_mod('tjt_footer_source', 'theme') !== 'template') return '';
  $id = (int) get_theme_mod('tjt_footer_template', 0);
  if (!$id || get_post_status($id) !== 'publish' || !class_exists('\Elementor\Plugin') || is_singular('elementor_library')) return '';
  return (string) \Elementor\Plugin::instance()->frontend->get_builder_content_for_display($id, true);
}

add_action('customize_register', function ($wp) {
  $sec = 'tjt_footer_sec';
  $p = 60;
  $add = function ($id, $default, $sanitize, array $control) use ($wp, $sec, &$p) {
    $wp->add_setting($id, ['default' => $default, 'sanitize_callback' => $sanitize]);
    $control['section'] = $sec; $control['priority'] = $p++;
    if (($control['type'] ?? '') === 'color') { unset($control['type']); $wp->add_control(new WP_Customize_Color_Control($wp, $id, $control)); }
    else $wp->add_control($id, $control);
  };
  $int = function ($min, $max, $def) { return function ($v) use ($min, $max, $def) { $v = (int) $v; return $v >= $min && $v <= $max ? $v : $def; }; };
  $bool = 'wp_validate_boolean';
  $theme = function () { return get_theme_mod('tjt_footer_source', 'theme') !== 'template'; };

  $wp->add_setting('tjt_footer_h_design', ['sanitize_callback' => '__return_empty_string']);
  $wp->add_control('tjt_footer_h_design', ['section' => $sec, 'type' => 'hidden', 'priority' => $p++, 'label' => __('Design', 'ticketjunkies-theme')]);
  $src = ['theme' => __('This footer (set up above)', 'ticketjunkies-theme'), 'template' => __('My Elementor template', 'ticketjunkies-theme')];
  $add('tjt_footer_source', 'theme', function ($v) use ($src) { return isset($src[$v]) ? $v : 'theme'; }, ['label' => __('Footer design', 'ticketjunkies-theme'), 'type' => 'select', 'choices' => $src,
    'description' => __('"My Elementor template": design the whole footer in Elementor, with any widgets you like (Templates → Saved Templates → "TicketJunkies Footer" is a ready-made starting point).', 'ticketjunkies-theme')]);
  $tpl = tjt_el_templates();
  $ids = get_option('tj_hf_templates', []);
  $edit = is_array($ids) && !empty($ids['footer']) && get_post_status((int) $ids['footer'])
    ? sprintf(__('<a href="%s" target="_blank">Edit "TicketJunkies Footer" in Elementor</a>', 'ticketjunkies-theme'), esc_url(admin_url('post.php?post=' . (int) $ids['footer'] . '&action=elementor'))) : '';
  $add('tjt_footer_template', '0', function ($v) use ($tpl) { return isset($tpl[(string) $v]) ? (string) $v : '0'; }, ['label' => __('Elementor template for the footer', 'ticketjunkies-theme'), 'type' => 'select', 'choices' => $tpl,
    'description' => $edit, 'active_callback' => function () { return get_theme_mod('tjt_footer_source', 'theme') === 'template'; }]);

  // colours (the old "Footer background (day mode)" moves here from Colours)
  $fb = $wp->get_control('tjt_footer_bg');
  if ($fb) { $fb->section = $sec; $fb->priority = $p++; $fb->label = __('Background (day mode)', 'ticketjunkies-theme'); }
  foreach ([
    'tjt_footer_bg_dark' => __('Background (night mode)', 'ticketjunkies-theme'), 'tjt_footer_ink_c' => __('Text & links (day mode)', 'ticketjunkies-theme'),
    'tjt_footer_ink_dark' => __('Text & links (night mode)', 'ticketjunkies-theme'), 'tjt_footer_muted_c' => __('Copyright & small text', 'ticketjunkies-theme'),
    'tjt_footer_hover' => __('Link when pointed at', 'ticketjunkies-theme'), 'tjt_footer_line' => __('Line above the footer', 'ticketjunkies-theme'),
  ] as $id => $label) $add($id, '', 'sanitize_hex_color', ['label' => $label, 'type' => 'color', 'description' => $id === 'tjt_footer_bg_dark' ? __('Leave colours empty to keep the original.', 'ticketjunkies-theme') : '']);
  $add('tjt_footer_pad', 30, $int(0, 140, 30), ['label' => __('Space above and below (px)', 'ticketjunkies-theme'), 'type' => 'number', 'input_attrs' => ['min' => 0, 'max' => 140], 'active_callback' => $theme]);
  $add('tjt_footer_logo_h', 34, $int(16, 140, 34), ['label' => __('Logo height (px)', 'ticketjunkies-theme'), 'type' => 'number', 'input_attrs' => ['min' => 16, 'max' => 140], 'active_callback' => $theme]);
  $add('tjt_footer_fs', 15, $int(11, 22, 15), ['label' => __('Text size (px)', 'ticketjunkies-theme'), 'type' => 'number', 'input_attrs' => ['min' => 11, 'max' => 22], 'active_callback' => $theme]);
  $add('tjt_footer_full', false, $bool, ['label' => __('Full width (no side margins on wide screens)', 'ticketjunkies-theme'), 'type' => 'checkbox', 'active_callback' => $theme]);
  $al = ['center' => __('In the middle', 'ticketjunkies-theme'), 'left' => __('On the left', 'ticketjunkies-theme')];
  $add('tjt_footer_m_align', 'center', function ($v) use ($al) { return isset($al[$v]) ? $v : 'center'; }, ['label' => __('On phones, line everything up', 'ticketjunkies-theme'), 'type' => 'select', 'choices' => $al, 'active_callback' => $theme]);
}, 30);

add_action('wp_head', function () {
  $c = function ($k) { return sanitize_hex_color((string) get_theme_mod($k, '')); };
  $n = function ($k, $d, $min, $max) { $v = (int) get_theme_mod($k, $d); return $v >= $min && $v <= $max ? $v : $d; };
  $F = 'body .tjt-footer';
  $day = 'html:not([data-theme="dark"]) body :is(.tjt-footer,.tjt-el-footer-wrap)';
  $night = 'html[data-theme="dark"] body :is(.tjt-footer,.tjt-el-footer-wrap)';
  $css = '';
  if ($v = $c('tjt_footer_bg_dark')) $css .= "$night{background:$v}";
  if ($v = $c('tjt_footer_ink_c')) $css .= "$day,$day a,$day .tjt-footer-menu a{color:$v}";
  if ($v = $c('tjt_footer_ink_dark')) $css .= "$night,$night a,$night .tjt-footer-menu a{color:$v}";
  if ($v = $c('tjt_footer_muted_c')) $css .= "$F .tjt-copy,$F .tjt-footer-text{color:$v}";
  if ($v = $c('tjt_footer_hover')) $css .= "$F a:hover,$F .tjt-footer-menu a:hover{color:$v!important}";
  if ($v = $c('tjt_footer_line')) $css .= "$F{border-top:1px solid $v}";
  $pad = $n('tjt_footer_pad', 30, 0, 140);
  if ($pad !== 30) $css .= "$F .tjt-footer-bottom{padding-top:{$pad}px;padding-bottom:{$pad}px}";
  $lh = $n('tjt_footer_logo_h', 34, 16, 140);
  if ($lh !== 34) $css .= "$F .tjt-footer-logo img,$F .tjt-footer-bottom img{height:{$lh}px}";
  $fs = $n('tjt_footer_fs', 15, 11, 22);
  if ($fs !== 15) $css .= "$F{font-size:{$fs}px}$F .tjt-copy,$F .tjt-footer-text{font-size:" . round($fs * 0.94, 1) . 'px}';
  if (get_theme_mod('tjt_footer_full', false)) $css .= "$F .tjt-container{max-width:none}";
  if (get_theme_mod('tjt_footer_m_align', 'center') === 'left') $css .= "@media (max-width:760px){ $F .tjt-footer-bottom>div{justify-self:start!important;text-align:left!important} $F .tjt-footer-menu ul{justify-content:flex-start!important} $F .tjt-social{justify-content:flex-start} }";
  if ($css !== '') echo '<style id="tjt-footer-custom">' . wp_strip_all_tags($css) . "</style>\n";
}, 26);
