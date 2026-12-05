<?php
if (!defined('ABSPATH')) exit;
use Elementor\Controls_Manager;
use Elementor\Group_Control_Typography;

/** TJ Category Filters: the category buttons. Clicking one shows that category's events in the search, map and grid. */
class TJEW_Categories extends TJEW_Widget {
  protected $tj_type = 'chips';
  public function get_name() { return 'tje_categories'; }
  public function get_title() { return 'TJ Category Filters'; }
  public function get_icon() { return 'eicon-tags'; }
  public function get_keywords() { return ['category', 'filter', 'buttons', 'chips', 'ticket junkies']; }
  const ICONS = ['Music' => '🎵', 'Nightlife' => '🪩', 'Comedy' => '🎤', 'Food & Drink' => '🍹', 'Sports' => '🏆', 'Arts' => '🎨', 'Business' => '💼', 'Community' => '🥁'];

  protected function register_controls() {
    $cats = self::categories();
    $this->start_controls_section('content', ['label' => 'Categories', 'tab' => Controls_Manager::TAB_CONTENT]);
    $this->add_control('show_all', ['label' => '"All" button', 'type' => Controls_Manager::SWITCHER, 'default' => 'yes']);
    $this->add_control('all_label', ['label' => '"All" wording', 'type' => Controls_Manager::TEXT, 'default' => 'All', 'condition' => ['show_all' => 'yes']]);
    $this->add_control('all_icon', ['label' => '"All" icon (emoji)', 'type' => Controls_Manager::TEXT, 'default' => '', 'placeholder' => '✨', 'condition' => ['show_all' => 'yes']]);
    $this->add_control('show_icons', ['label' => 'Category icons', 'type' => Controls_Manager::SWITCHER, 'default' => '', 'description' => 'Shows each category\'s standard icon (🎵 Music, 🎤 Comedy …) unless you pick your own below.']);
    $this->add_control('custom', ['label' => 'Choose the categories shown', 'type' => Controls_Manager::SWITCHER, 'default' => '', 'separator' => 'before', 'description' => 'Off = every category, in the standard order.']);
    $rep = new \Elementor\Repeater();
    $rep->add_control('cat', ['label' => 'Category', 'type' => Controls_Manager::SELECT, 'options' => array_combine($cats, $cats), 'default' => $cats[0] ?? 'Music']);
    $rep->add_control('label', ['label' => 'Name shown', 'type' => Controls_Manager::TEXT, 'default' => '', 'placeholder' => 'Same as the category']);
    $rep->add_control('icon', ['label' => 'Icon (emoji)', 'type' => Controls_Manager::TEXT, 'default' => '', 'placeholder' => '🎵']);
    $rows = []; foreach ($cats as $c) $rows[] = ['cat' => $c, 'label' => '', 'icon' => self::ICONS[$c] ?? ''];
    $this->add_control('items', ['label' => 'Categories (drag to reorder)', 'type' => Controls_Manager::REPEATER, 'fields' => $rep->get_controls(), 'default' => $rows, 'title_field' => '{{{ icon }}} {{{ label || cat }}}', 'condition' => ['custom' => 'yes']]);
    $this->add_control('layout', ['label' => 'When there is not enough room', 'type' => Controls_Manager::SELECT, 'default' => 'wrap', 'separator' => 'before', 'options' => ['wrap' => 'Go onto more lines', 'scroll' => 'Stay on one line (swipe sideways)']]);
    $this->end_controls_section();

    // ---------- Style
    $row = self::s('.chips'); $chip = self::s('.chips .chip'); $on = self::s('.chips .chip.active');
    $this->start_controls_section('st_layout', ['label' => 'Layout', 'tab' => Controls_Manager::TAB_STYLE]);
    $this->add_responsive_control('align', ['label' => 'Line up', 'type' => Controls_Manager::CHOOSE, 'options' => ['flex-start' => ['title' => 'Left', 'icon' => 'eicon-text-align-left'], 'center' => ['title' => 'Centre', 'icon' => 'eicon-text-align-center'], 'flex-end' => ['title' => 'Right', 'icon' => 'eicon-text-align-right'], 'space-between' => ['title' => 'Spread out', 'icon' => 'eicon-text-align-justify']], 'selectors' => [$row => 'justify-content: {{VALUE}};']]);
    $this->add_responsive_control('gap', ['label' => 'Space between buttons', 'type' => Controls_Manager::SLIDER, 'range' => ['px' => ['min' => 0, 'max' => 40]], 'selectors' => [$row => 'gap: {{SIZE}}px;']]);
    $this->add_responsive_control('below', ['label' => 'Space underneath', 'type' => Controls_Manager::SLIDER, 'range' => ['px' => ['min' => 0, 'max' => 80]], 'selectors' => [$row => 'margin-bottom: {{SIZE}}px;']]);
    $this->end_controls_section();

    $this->start_controls_section('st_chip', ['label' => 'Buttons', 'tab' => Controls_Manager::TAB_STYLE]);
    $this->add_group_control(Group_Control_Typography::get_type(), ['name' => 'chip_type', 'label' => 'Font', 'selector' => $chip]);
    $this->add_responsive_control('icon_size', ['label' => 'Icon size', 'type' => Controls_Manager::SLIDER, 'range' => ['px' => ['min' => 10, 'max' => 40]], 'selectors' => [self::s('.chips .chip-ico') => 'font-size: {{SIZE}}px;']]);
    $this->add_responsive_control('shape', ['label' => 'Shape (corners)', 'type' => Controls_Manager::SLIDER, 'range' => ['px' => ['min' => 0, 'max' => 99]], 'description' => '0 = square, 99 = round pill', 'selectors' => [$chip => 'border-radius: {{SIZE}}px;']]);
    $this->add_responsive_control('pad', ['label' => 'Padding', 'type' => Controls_Manager::DIMENSIONS, 'size_units' => ['px'], 'selectors' => [$chip => 'padding: {{TOP}}{{UNIT}} {{RIGHT}}{{UNIT}} {{BOTTOM}}{{UNIT}} {{LEFT}}{{UNIT}};']]);
    $this->add_control('border_w', ['label' => 'Border width', 'type' => Controls_Manager::SLIDER, 'range' => ['px' => ['min' => 0, 'max' => 6]], 'selectors' => [$chip => 'border-width: {{SIZE}}px;']]);
    $this->start_controls_tabs('chip_tabs');
    foreach (['n' => ['Normal', $chip], 'h' => ['Hover', $chip . ':hover'], 'a' => ['Selected', $on]] as $k => $t) {
      $this->start_controls_tab('chip_' . $k, ['label' => $t[0]]);
      $this->add_control('chip_bg_' . $k, ['label' => 'Background', 'type' => Controls_Manager::COLOR, 'selectors' => [$t[1] => 'background: {{VALUE}};']]);
      $this->add_control('chip_fg_' . $k, ['label' => 'Text colour', 'type' => Controls_Manager::COLOR, 'selectors' => [$t[1] => 'color: {{VALUE}};']]);
      $this->add_control('chip_bd_' . $k, ['label' => 'Border colour', 'type' => Controls_Manager::COLOR, 'selectors' => [$t[1] => 'border-color: {{VALUE}};']]);
      $this->end_controls_tab();
    }
    $this->end_controls_tabs();
    $this->end_controls_section();
  }

  protected function tj_opts(array $s) {
    $o = ['showAll' => self::yes($s, 'show_all'), 'allLabel' => self::str($s, 'all_label') ?: 'All', 'allIcon' => self::str($s, 'all_icon'), 'showIcons' => self::yes($s, 'show_icons', ''), 'layout' => ($s['layout'] ?? 'wrap') === 'scroll' ? 'scroll' : 'wrap'];
    if (self::yes($s, 'custom', '') && !empty($s['items']) && is_array($s['items'])) {
      $o['items'] = [];
      foreach ($s['items'] as $r) if (!empty($r['cat'])) $o['items'][] = ['cat' => (string) $r['cat'], 'label' => trim((string) ($r['label'] ?? '')), 'icon' => trim((string) ($r['icon'] ?? ''))];
    }
    return $o;
  }
}
