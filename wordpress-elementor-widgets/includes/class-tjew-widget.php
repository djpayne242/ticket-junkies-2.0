<?php
if (!defined('ABSPATH')) exit;

use Elementor\Controls_Manager;
use Elementor\Group_Control_Typography;
use Elementor\Group_Control_Border;
use Elementor\Group_Control_Box_Shadow;

/**
 * Shared base for the Ticket Junkies widgets.
 * The live widgets (search, weather, categories, map, grid) print the same placeholder the TicketJunkies plugin uses
 * (<div class="tj-root tj-widget" data-tj-widget="…" data-tj-opts="…">). The plugin's own script fills it with live
 * data from the event database, exactly like the old shortcodes, but with the options chosen here.
 * Style settings are CSS rules aimed at that output, so they change what visitors see.
 */
abstract class TJEW_Widget extends \Elementor\Widget_Base {
  /** data-tj-widget type drawn by the TicketJunkies plugin */
  protected $tj_type = '';
  public function get_categories() { return [TJEW_CATEGORY]; }
  public function get_style_depends(): array { return ['tj', 'tjew']; }
  public function get_script_depends(): array { return ['tj-app']; }
  protected function is_dynamic_content(): bool { return true; }
  public function get_custom_help_url() { return admin_url('admin.php?page=tjew'); }

  /** Selector inside the widget's live TicketJunkies area */
  protected static function s($sel) { return '{{WRAPPER}} .tj-root ' . $sel; }
  protected static function yes(array $s, $k, $def = 'yes') { return (($s[$k] ?? $def) === 'yes'); }
  protected static function str(array $s, $k) { return trim((string) ($s[$k] ?? '')); }

  /** Options sent to the front-end widget (override) */
  protected function tj_opts(array $s) { return []; }

  protected function render() {
    if (!class_exists('TJ_Frontend')) { echo '<div class="elementor-alert elementor-alert-warning">The TicketJunkies plugin must be active.</div>'; return; }
    echo TJ_Frontend::widget_html($this->tj_type, $this->tj_opts($this->get_settings_for_display())); // phpcs:ignore -- built and escaped by TJ_Frontend
  }

  // ------------------------------------------------------------------ reusable control sets
  protected function c_text_style($id, $label, $sel, $color = true) {
    $this->add_group_control(Group_Control_Typography::get_type(), ['name' => $id . '_type', 'label' => $label . ' – font', 'selector' => $sel]);
    if ($color) $this->add_control($id . '_color', ['label' => $label . ' – colour', 'type' => Controls_Manager::COLOR, 'selectors' => [$sel => 'color: {{VALUE}};']]);
  }
  /** Normal / hover colour tabs for a button-like element */
  protected function c_button_style($id, $sel, $hover_sel = null) {
    $hover_sel = $hover_sel ?: $sel . ':hover';
    $this->add_group_control(Group_Control_Typography::get_type(), ['name' => $id . '_type', 'label' => 'Font', 'selector' => $sel]);
    $this->start_controls_tabs($id . '_tabs');
    $this->start_controls_tab($id . '_n', ['label' => 'Normal']);
    $this->add_control($id . '_bg', ['label' => 'Background', 'type' => Controls_Manager::COLOR, 'selectors' => [$sel => 'background: {{VALUE}} !important; border-color: {{VALUE}};']]);
    $this->add_control($id . '_fg', ['label' => 'Text colour', 'type' => Controls_Manager::COLOR, 'selectors' => [$sel => 'color: {{VALUE}} !important;']]);
    $this->end_controls_tab();
    $this->start_controls_tab($id . '_h', ['label' => 'Hover']);
    $this->add_control($id . '_bg_h', ['label' => 'Background', 'type' => Controls_Manager::COLOR, 'selectors' => [$hover_sel => 'background: {{VALUE}} !important; border-color: {{VALUE}};']]);
    $this->add_control($id . '_fg_h', ['label' => 'Text colour', 'type' => Controls_Manager::COLOR, 'selectors' => [$hover_sel => 'color: {{VALUE}} !important;']]);
    $this->end_controls_tab();
    $this->end_controls_tabs();
    $this->add_responsive_control($id . '_radius', ['label' => 'Corners', 'type' => Controls_Manager::SLIDER, 'size_units' => ['px'], 'range' => ['px' => ['min' => 0, 'max' => 60]], 'separator' => 'before', 'selectors' => [$sel => 'border-radius: {{SIZE}}{{UNIT}};']]);
    $this->add_responsive_control($id . '_pad', ['label' => 'Padding', 'type' => Controls_Manager::DIMENSIONS, 'size_units' => ['px', 'em'], 'selectors' => [$sel => 'padding: {{TOP}}{{UNIT}} {{RIGHT}}{{UNIT}} {{BOTTOM}}{{UNIT}} {{LEFT}}{{UNIT}};']]);
  }
  /** Background, border, corners, shadow and padding of a box */
  protected function c_box_style($id, $sel, $pad = true) {
    $this->add_control($id . '_bg', ['label' => 'Background', 'type' => Controls_Manager::COLOR, 'selectors' => [$sel => 'background: {{VALUE}};']]);
    $this->add_group_control(Group_Control_Border::get_type(), ['name' => $id . '_border', 'label' => 'Border', 'selector' => $sel]);
    $this->add_responsive_control($id . '_radius', ['label' => 'Corners', 'type' => Controls_Manager::SLIDER, 'size_units' => ['px'], 'range' => ['px' => ['min' => 0, 'max' => 60]], 'selectors' => [$sel => 'border-radius: {{SIZE}}{{UNIT}};']]);
    $this->add_group_control(Group_Control_Box_Shadow::get_type(), ['name' => $id . '_shadow', 'label' => 'Shadow', 'selector' => $sel]);
    if ($pad) $this->add_responsive_control($id . '_pad', ['label' => 'Padding', 'type' => Controls_Manager::DIMENSIONS, 'size_units' => ['px', 'em'], 'selectors' => [$sel => 'padding: {{TOP}}{{UNIT}} {{RIGHT}}{{UNIT}} {{BOTTOM}}{{UNIT}} {{LEFT}}{{UNIT}};']]);
  }
  /** Category names from the TicketJunkies plugin */
  protected static function categories() { return class_exists('TJ_Store') && isset(TJ_Store::$CATEGORIES) ? (array) TJ_Store::$CATEGORIES : ['Music', 'Nightlife', 'Comedy', 'Food & Drink', 'Sports', 'Arts', 'Business', 'Community']; }
  protected function c_note($id, $html) { $this->add_control($id, ['type' => Controls_Manager::RAW_HTML, 'raw' => '<small style="line-height:1.5">' . $html . '</small>', 'content_classes' => 'elementor-descriptor']); }
}
