<?php
if (!defined('ABSPATH')) exit;
use Elementor\Controls_Manager;

/** TJ Event Search: keyword box + Category / Organizer / Venue / Date filters. Searching opens the home page with the results. */
class TJEW_Search extends TJEW_Widget {
  protected $tj_type = 'search';
  public function get_name() { return 'tje_search'; }
  public function get_title() { return 'TJ Event Search'; }
  public function get_icon() { return 'eicon-search'; }
  public function get_keywords() { return ['search', 'filter', 'event', 'ticket junkies']; }

  protected function register_controls() {
    $this->start_controls_section('content', ['label' => 'Search box', 'tab' => Controls_Manager::TAB_CONTENT]);
    $this->add_control('placeholder', ['label' => 'Placeholder', 'type' => Controls_Manager::TEXT, 'default' => 'Search events, venues, organizers…', 'label_block' => true]);
    $this->add_control('button', ['label' => 'Search button wording', 'type' => Controls_Manager::TEXT, 'default' => 'Search']);
    $this->add_control('layout', ['label' => 'Layout', 'type' => Controls_Manager::SELECT, 'default' => 'stacked', 'options' => ['stacked' => 'Filters under the search box', 'inline' => 'Search box and filters side by side']]);
    $this->add_control('clear_text', ['label' => '"Clear search" link', 'type' => Controls_Manager::TEXT, 'default' => '✕ Clear search']);
    $this->end_controls_section();

    $this->start_controls_section('filters', ['label' => 'Filters', 'tab' => Controls_Manager::TAB_CONTENT]);
    foreach (['category' => 'Category', 'organizer' => 'Organizer', 'venue' => 'Venue', 'date' => 'Date'] as $k => $l) {
      $this->add_control('show_' . $k, ['label' => $l . ' filter', 'type' => Controls_Manager::SWITCHER, 'default' => 'yes', 'separator' => $k === 'category' ? 'none' : 'before']);
      $this->add_control($k . '_label', ['label' => 'Label', 'type' => Controls_Manager::TEXT, 'default' => $l, 'condition' => ['show_' . $k => 'yes']]);
    }
    $this->c_note('filters_note', 'The categories come from the TicketJunkies settings; organizers and venues are filled in from your live events.');
    $this->end_controls_section();

    // ---------- Style
    $box = self::s('form.search.search-adv');
    $this->start_controls_section('st_box', ['label' => 'Box', 'tab' => Controls_Manager::TAB_STYLE]);
    $this->add_responsive_control('max_w', ['label' => 'Maximum width', 'type' => Controls_Manager::SLIDER, 'size_units' => ['px', '%'], 'range' => ['px' => ['min' => 320, 'max' => 1600], '%' => ['min' => 20, 'max' => 100]], 'selectors' => [$box => 'max-width: {{SIZE}}{{UNIT}};']]);
    $this->c_box_style('box', $box);
    $this->end_controls_section();

    $this->start_controls_section('st_input', ['label' => 'Keyword box', 'tab' => Controls_Manager::TAB_STYLE]);
    $in = self::s('.sf-main input');
    $this->add_group_control(\Elementor\Group_Control_Typography::get_type(), ['name' => 'in_type', 'label' => 'Font', 'selector' => $in]);
    $this->add_control('in_color', ['label' => 'Text colour', 'type' => Controls_Manager::COLOR, 'selectors' => [$in => 'color: {{VALUE}};']]);
    $this->add_control('in_ph', ['label' => 'Placeholder colour', 'type' => Controls_Manager::COLOR, 'selectors' => [$in . '::placeholder' => 'color: {{VALUE}}; opacity: 1;']]);
    $this->add_control('in_bg', ['label' => 'Background', 'type' => Controls_Manager::COLOR, 'selectors' => [$in => 'background: {{VALUE}};']]);
    $this->add_responsive_control('in_radius', ['label' => 'Corners', 'type' => Controls_Manager::SLIDER, 'range' => ['px' => ['min' => 0, 'max' => 40]], 'selectors' => [$in => 'border-radius: {{SIZE}}px;']]);
    $this->end_controls_section();

    $this->start_controls_section('st_btn', ['label' => 'Search button', 'tab' => Controls_Manager::TAB_STYLE]);
    $this->c_button_style('btn', self::s('.sf-main .btn'));
    $this->end_controls_section();

    $this->start_controls_section('st_f', ['label' => 'Filters', 'tab' => Controls_Manager::TAB_STYLE]);
    $f = self::s('.search-adv .sf');
    $this->add_control('f_bg', ['label' => 'Field background', 'type' => Controls_Manager::COLOR, 'selectors' => [$f => 'background: {{VALUE}};']]);
    $this->add_control('f_line', ['label' => 'Field border', 'type' => Controls_Manager::COLOR, 'selectors' => [$f => 'border-color: {{VALUE}};']]);
    $this->add_responsive_control('f_radius', ['label' => 'Field corners', 'type' => Controls_Manager::SLIDER, 'range' => ['px' => ['min' => 0, 'max' => 30]], 'selectors' => [$f => 'border-radius: {{SIZE}}px;']]);
    $this->add_control('f_label', ['label' => 'Label colour', 'type' => Controls_Manager::COLOR, 'selectors' => [$f . ' span' => 'color: {{VALUE}};']]);
    $this->add_group_control(\Elementor\Group_Control_Typography::get_type(), ['name' => 'f_label_type', 'label' => 'Label font', 'selector' => $f . ' span']);
    $this->add_control('f_val', ['label' => 'Choice colour', 'type' => Controls_Manager::COLOR, 'selectors' => [$f . ' select, ' . $f . ' input' => 'color: {{VALUE}};']]);
    $this->add_responsive_control('f_cols', ['label' => 'Filters per row', 'type' => Controls_Manager::SLIDER, 'range' => ['px' => ['min' => 1, 'max' => 4]], 'selectors' => [self::s('.search-adv .sf-grid') => 'grid-template-columns: repeat({{SIZE}}, minmax(0, 1fr));']]);
    $this->add_control('clear_color', ['label' => '"Clear search" colour', 'type' => Controls_Manager::COLOR, 'selectors' => [self::s('.sf-clear') => 'color: {{VALUE}};']]);
    $this->end_controls_section();
  }

  protected function tj_opts(array $s) {
    $o = ['placeholder' => self::str($s, 'placeholder'), 'button' => self::str($s, 'button'), 'layout' => ($s['layout'] ?? 'stacked') === 'inline' ? 'inline' : 'stacked', 'clearText' => self::str($s, 'clear_text')];
    foreach (['category', 'organizer', 'venue', 'date'] as $k) {
      $o['show' . ucfirst($k)] = self::yes($s, 'show_' . $k);
      $o[$k . 'Label'] = self::str($s, $k . '_label');
    }
    return $o;
  }
}
