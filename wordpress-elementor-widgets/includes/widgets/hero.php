<?php
if (!defined('ABSPATH')) exit;
use Elementor\Controls_Manager;
use Elementor\Group_Control_Typography;
use Elementor\Group_Control_Background;
use Elementor\Group_Control_Text_Shadow;

/**
 * TJ Hero Section: the orange & blue "Get your ticket fix." banner as one block: heading, text, background picture,
 * overlay, the event search and buttons. (The rebuilt home page uses the same design from separate native Elementor
 * widgets in a container; this block is handy for adding the banner to other pages.)
 */
class TJEW_Hero extends TJEW_Widget {
  public function get_name() { return 'tje_hero'; }
  public function get_title() { return 'TJ Hero Section'; }
  public function get_icon() { return 'eicon-banner'; }
  public function get_keywords() { return ['hero', 'banner', 'header', 'search', 'ticket junkies']; }
  public function get_script_depends(): array { return ['tj-app']; } // only for the optional search box

  protected function register_controls() {
    $this->start_controls_section('content', ['label' => 'Text', 'tab' => Controls_Manager::TAB_CONTENT]);
    $this->add_control('heading', ['label' => 'Main heading', 'type' => Controls_Manager::TEXTAREA, 'rows' => 2, 'default' => 'Get your ticket fix.', 'dynamic' => ['active' => true]]);
    $this->add_control('tag', ['label' => 'Heading level', 'type' => Controls_Manager::SELECT, 'default' => 'h1', 'options' => ['h1' => 'H1 (main page title)', 'h2' => 'H2', 'h3' => 'H3', 'div' => 'Not a heading']]);
    $this->add_control('subtitle', ['label' => 'Subtitle', 'type' => Controls_Manager::WYSIWYG, 'default' => '<p>Discover the hottest parties, concerts, comedy shows and festivals — or launch your own event and start selling tickets in minutes.</p>', 'dynamic' => ['active' => true]]);
    $this->end_controls_section();

    $this->start_controls_section('search', ['label' => 'Event search', 'tab' => Controls_Manager::TAB_CONTENT]);
    $this->add_control('show_search', ['label' => 'Search box', 'type' => Controls_Manager::SWITCHER, 'default' => 'yes']);
    $this->add_control('placeholder', ['label' => 'Placeholder', 'type' => Controls_Manager::TEXT, 'default' => 'Search events, venues, organizers…', 'label_block' => true, 'condition' => ['show_search' => 'yes']]);
    $this->add_control('button', ['label' => 'Search button wording', 'type' => Controls_Manager::TEXT, 'default' => 'Search', 'condition' => ['show_search' => 'yes']]);
    foreach (['category' => 'Category', 'organizer' => 'Organizer', 'venue' => 'Venue', 'date' => 'Date'] as $k => $l) $this->add_control('show_' . $k, ['label' => $l . ' filter', 'type' => Controls_Manager::SWITCHER, 'default' => 'yes', 'condition' => ['show_search' => 'yes']]);
    $this->c_note('search_note', 'For more search settings and styling use the separate "TJ Event Search" widget and switch this box off.');
    $this->end_controls_section();

    $this->start_controls_section('buttons', ['label' => 'Buttons', 'tab' => Controls_Manager::TAB_CONTENT]);
    $this->add_control('lead', ['label' => 'Text before the buttons', 'type' => Controls_Manager::TEXT, 'default' => 'Hosting an event?', 'label_block' => true]);
    $this->add_control('lead_who', ['label' => 'Who sees that text', 'type' => Controls_Manager::SELECT, 'default' => 'guests', 'options' => ['all' => 'Everyone', 'guests' => 'Everyone except organizers', 'org' => 'Only organizers']]);
    $rep = new \Elementor\Repeater();
    $rep->add_control('text', ['label' => 'Wording', 'type' => Controls_Manager::TEXT, 'default' => 'Button']);
    $rep->add_control('link', ['label' => 'Link', 'type' => Controls_Manager::URL, 'default' => ['url' => '#'], 'dynamic' => ['active' => true]]);
    $rep->add_control('look', ['label' => 'Look', 'type' => Controls_Manager::SELECT, 'default' => 'link', 'options' => ['primary' => 'Orange button', 'green' => 'Green button', 'white' => 'White button', 'link' => 'Underlined link']]);
    $rep->add_control('who', ['label' => 'Who sees it', 'type' => Controls_Manager::SELECT, 'default' => 'all', 'options' => ['all' => 'Everyone', 'guests' => 'Everyone except organizers', 'org' => 'Only organizers']]);
    $reg = function_exists('tj_route_url') ? tj_route_url('#/register?role=organizer') : home_url('/');
    $create = function_exists('tj_route_url') ? tj_route_url('#/create') : home_url('/');
    $this->add_control('btns', ['label' => 'Buttons', 'type' => Controls_Manager::REPEATER, 'fields' => $rep->get_controls(), 'title_field' => '{{{ text }}}', 'prevent_empty' => false, 'default' => [
      ['text' => 'Become an organizer →', 'link' => ['url' => $reg], 'look' => 'link', 'who' => 'guests'],
      ['text' => '+ Create an event', 'link' => ['url' => $create], 'look' => 'green', 'who' => 'org'],
    ]]);
    $this->end_controls_section();

    // ---------- Style
    $box = '{{WRAPPER}} .tjew-hero';
    $this->start_controls_section('st_bg', ['label' => 'Background', 'tab' => Controls_Manager::TAB_STYLE]);
    $this->add_group_control(Group_Control_Background::get_type(), ['name' => 'bg', 'types' => ['classic', 'gradient'], 'selector' => $box, 'fields_options' => [
      'background' => ['default' => 'gradient'], 'gradient_type' => ['default' => 'radial'], 'gradient_position' => ['default' => 'bottom left'],
      'color' => ['default' => 'rgba(235,116,42,0.82)'], 'color_stop' => ['default' => ['unit' => '%', 'size' => 0]], 'color_b' => ['default' => '#2A5594'], 'color_b_stop' => ['default' => ['unit' => '%', 'size' => 48]],
      'image' => ['description' => 'Choose a picture, then set its position and size below.']]]);
    $this->add_control('carousel', ['label' => 'Use the Admin Panel → Hero carousel pictures', 'type' => Controls_Manager::SWITCHER, 'default' => 'yes', 'separator' => 'before', 'description' => 'Only used while no background picture is chosen here.']);
    $this->add_control('ov_head', ['label' => 'Overlay (tint over the picture)', 'type' => Controls_Manager::HEADING, 'separator' => 'before']);
    $this->add_group_control(Group_Control_Background::get_type(), ['name' => 'ov', 'types' => ['classic', 'gradient'], 'selector' => '{{WRAPPER}} .tjew-hero-ov', 'fields_options' => [
      'background' => ['default' => 'gradient'], 'gradient_type' => ['default' => 'radial'], 'gradient_position' => ['default' => 'top right'],
      'color' => ['default' => 'rgba(132,214,95,0.55)'], 'color_stop' => ['default' => ['unit' => '%', 'size' => 0]], 'color_b' => ['default' => 'rgba(132,214,95,0)'], 'color_b_stop' => ['default' => ['unit' => '%', 'size' => 38]]]]);
    $this->add_control('ov_opacity', ['label' => 'Overlay strength', 'type' => Controls_Manager::SLIDER, 'range' => ['px' => ['min' => 0, 'max' => 1, 'step' => 0.05]], 'default' => ['size' => 1], 'selectors' => ['{{WRAPPER}} .tjew-hero-ov' => 'opacity: {{SIZE}};'], 'description' => 'Tints the background picture so the white text stays readable. (Hero carousel pictures use the tint set in the Admin Panel.)']);
    $this->end_controls_section();

    $this->start_controls_section('st_box', ['label' => 'Size & spacing', 'tab' => Controls_Manager::TAB_STYLE]);
    $this->add_responsive_control('min_h', ['label' => 'Minimum height', 'type' => Controls_Manager::SLIDER, 'size_units' => ['px', 'vh'], 'range' => ['px' => ['min' => 0, 'max' => 1000], 'vh' => ['min' => 0, 'max' => 100]], 'selectors' => [$box => 'min-height: {{SIZE}}{{UNIT}};']]);
    $this->add_responsive_control('pad', ['label' => 'Padding', 'type' => Controls_Manager::DIMENSIONS, 'size_units' => ['px', 'em', '%'], 'selectors' => [$box => 'padding: {{TOP}}{{UNIT}} {{RIGHT}}{{UNIT}} {{BOTTOM}}{{UNIT}} {{LEFT}}{{UNIT}};']]);
    $this->add_responsive_control('radius', ['label' => 'Corners', 'type' => Controls_Manager::SLIDER, 'range' => ['px' => ['min' => 0, 'max' => 60]], 'selectors' => [$box => 'border-radius: {{SIZE}}px;']]);
    $this->add_responsive_control('valign', ['label' => 'Content up / down', 'type' => Controls_Manager::SELECT, 'default' => '', 'options' => ['' => 'Middle', 'flex-start' => 'Top', 'flex-end' => 'Bottom'], 'selectors' => [$box => 'justify-content: {{VALUE}};']]);
    $this->add_responsive_control('align', ['label' => 'Line up', 'type' => Controls_Manager::CHOOSE, 'options' => ['left' => ['title' => 'Left', 'icon' => 'eicon-text-align-left'], 'center' => ['title' => 'Centre', 'icon' => 'eicon-text-align-center'], 'right' => ['title' => 'Right', 'icon' => 'eicon-text-align-right']],
      'selectors_dictionary' => ['left' => 'text-align:left;align-items:flex-start;', 'center' => 'text-align:center;align-items:center;', 'right' => 'text-align:right;align-items:flex-end;'], 'selectors' => ['{{WRAPPER}} .tjew-hero-in' => '{{VALUE}}']]);
    $this->add_responsive_control('gap', ['label' => 'Space between parts', 'type' => Controls_Manager::SLIDER, 'range' => ['px' => ['min' => 0, 'max' => 60]], 'selectors' => ['{{WRAPPER}} .tjew-hero-in' => 'gap: {{SIZE}}px;']]);
    $this->add_responsive_control('content_w', ['label' => 'Content width', 'type' => Controls_Manager::SLIDER, 'size_units' => ['px', '%'], 'range' => ['px' => ['min' => 300, 'max' => 1600], '%' => ['min' => 30, 'max' => 100]], 'selectors' => ['{{WRAPPER}} .tjew-hero-in' => 'max-width: {{SIZE}}{{UNIT}};']]);
    $this->end_controls_section();

    $this->start_controls_section('st_text', ['label' => 'Heading & text', 'tab' => Controls_Manager::TAB_STYLE]);
    $this->add_control('text_color', ['label' => 'Text colour', 'type' => Controls_Manager::COLOR, 'selectors' => [$box => 'color: {{VALUE}};', '{{WRAPPER}} .tjew-hero-h, {{WRAPPER}} .tjew-hero-sub, {{WRAPPER}} .tjew-hero-lead, {{WRAPPER}} .tjew-btn-link' => 'color: {{VALUE}};']]);
    $this->add_group_control(Group_Control_Typography::get_type(), ['name' => 'h_type', 'label' => 'Heading font', 'selector' => '{{WRAPPER}} .tjew-hero-h']);
    $this->add_control('h_color', ['label' => 'Heading colour', 'type' => Controls_Manager::COLOR, 'selectors' => ['{{WRAPPER}} .tjew-hero-h' => 'color: {{VALUE}};']]);
    $this->add_group_control(Group_Control_Text_Shadow::get_type(), ['name' => 'h_shadow', 'label' => 'Heading shadow', 'selector' => '{{WRAPPER}} .tjew-hero-h']);
    $this->add_group_control(Group_Control_Typography::get_type(), ['name' => 'sub_type', 'label' => 'Subtitle font', 'selector' => '{{WRAPPER}} .tjew-hero-sub', 'separator' => 'before']);
    $this->add_control('sub_color', ['label' => 'Subtitle colour', 'type' => Controls_Manager::COLOR, 'selectors' => ['{{WRAPPER}} .tjew-hero-sub' => 'color: {{VALUE}};']]);
    $this->add_responsive_control('sub_w', ['label' => 'Subtitle width', 'type' => Controls_Manager::SLIDER, 'size_units' => ['px', '%'], 'range' => ['px' => ['min' => 200, 'max' => 1400]], 'selectors' => ['{{WRAPPER}} .tjew-hero-sub' => 'max-width: {{SIZE}}{{UNIT}};']]);
    $this->end_controls_section();

    $this->start_controls_section('st_btn', ['label' => 'Buttons', 'tab' => Controls_Manager::TAB_STYLE]);
    $this->c_button_style('b', '{{WRAPPER}} .tjew-btn:not(.tjew-btn-link)');
    $this->c_text_style('lead', 'Text before the buttons', '{{WRAPPER}} .tjew-hero-lead');
    $this->end_controls_section();
  }

  private static function who_class($who) { return $who === 'org' ? ' tj-el-org-only' : ($who === 'guests' ? ' tj-el-hide-org' : ''); }

  protected function render() {
    $s = $this->get_settings_for_display();
    $has_img = ($s['bg_background'] ?? '') === 'classic' && !empty($s['bg_image']['url']);
    $carousel = !$has_img && ($s['carousel'] ?? 'yes') === 'yes';
    $tag = in_array($s['tag'] ?? 'h1', ['h1', 'h2', 'h3', 'div'], true) ? $s['tag'] : 'h1';
    echo '<section class="tjew-hero' . ($carousel ? ' tj-hero-box' : '') . '"><div class="tjew-hero-ov" aria-hidden="true"></div><div class="tjew-hero-in">';
    if (trim((string) ($s['heading'] ?? '')) !== '') echo '<' . $tag . ' class="tjew-hero-h">' . nl2br(esc_html($s['heading'])) . '</' . $tag . '>';
    if (trim(wp_strip_all_tags((string) ($s['subtitle'] ?? ''))) !== '') echo '<div class="tjew-hero-sub">' . wp_kses_post($s['subtitle']) . '</div>';
    if (($s['show_search'] ?? 'yes') === 'yes' && class_exists('TJ_Frontend')) {
      $o = ['placeholder' => trim((string) ($s['placeholder'] ?? '')), 'button' => trim((string) ($s['button'] ?? ''))];
      foreach (['category', 'organizer', 'venue', 'date'] as $k) $o['show' . ucfirst($k)] = ($s['show_' . $k] ?? 'yes') === 'yes';
      echo '<div class="tjew-hero-search">' . TJ_Frontend::widget_html('search', $o) . '</div>'; // phpcs:ignore -- built and escaped by TJ_Frontend
    }
    $btns = '';
    foreach ((array) ($s['btns'] ?? []) as $b) {
      $t = trim((string) ($b['text'] ?? ''));
      if ($t === '') continue;
      $url = !empty($b['link']['url']) ? $b['link']['url'] : '#';
      $look = in_array($b['look'] ?? 'link', ['primary', 'green', 'white', 'link'], true) ? $b['look'] : 'link';
      $attr = (!empty($b['link']['is_external']) ? ' target="_blank"' : '') . (!empty($b['link']['nofollow']) ? ' rel="nofollow"' : '');
      $btns .= '<a class="tjew-btn tjew-btn-' . $look . self::who_class($b['who'] ?? 'all') . '" href="' . esc_url($url) . '"' . $attr . '>' . esc_html($t) . '</a>';
    }
    $lead = trim((string) ($s['lead'] ?? ''));
    if ($btns !== '' || $lead !== '') echo '<div class="tjew-hero-btns">' . ($lead !== '' ? '<span class="tjew-hero-lead' . self::who_class($s['lead_who'] ?? 'guests') . '">' . esc_html($lead) . '</span>' : '') . $btns . '</div>'; // phpcs:ignore -- escaped above
    echo '</div></section>';
  }
}
