<?php
if (!defined('ABSPATH')) exit;
use Elementor\Controls_Manager;
use Elementor\Group_Control_Typography;

/** TJ Weather: the slim clock & weather bar (current weather + forecast for the visitor's area or a fixed place). */
class TJEW_Weather extends TJEW_Widget {
  protected $tj_type = 'weather';
  public function get_name() { return 'tje_weather'; }
  public function get_title() { return 'TJ Weather'; }
  public function get_icon() { return 'eicon-clock-o'; }
  public function get_keywords() { return ['weather', 'clock', 'forecast', 'ticket junkies']; }

  protected function register_controls() {
    $this->start_controls_section('wx', ['label' => 'Weather', 'tab' => Controls_Manager::TAB_CONTENT]);
    $this->add_control('show_weather', ['label' => 'Show the weather', 'type' => Controls_Manager::SWITCHER, 'default' => 'yes']);
    $this->add_control('location', ['label' => 'Location', 'type' => Controls_Manager::SELECT, 'default' => 'visitor', 'options' => ['visitor' => "Visitor's area (automatic)", 'fixed' => 'A fixed place'], 'condition' => ['show_weather' => 'yes']]);
    $this->add_control('place', ['label' => 'Place', 'type' => Controls_Manager::TEXT, 'default' => '', 'placeholder' => 'Nassau, Bahamas', 'label_block' => true, 'condition' => ['show_weather' => 'yes', 'location' => 'fixed'], 'description' => 'A town or city. It is looked up on the map automatically.']);
    $this->add_control('lat', ['label' => 'Latitude (optional)', 'type' => Controls_Manager::TEXT, 'default' => '', 'placeholder' => '25.0443', 'condition' => ['show_weather' => 'yes', 'location' => 'fixed']]);
    $this->add_control('lng', ['label' => 'Longitude (optional)', 'type' => Controls_Manager::TEXT, 'default' => '', 'placeholder' => '-77.3504', 'condition' => ['show_weather' => 'yes', 'location' => 'fixed'], 'description' => 'Fill in both for an exact spot; leave empty to use the place name.']);
    $this->add_control('units', ['label' => 'Temperature', 'type' => Controls_Manager::SELECT, 'default' => 'F', 'options' => ['F' => '°F (Fahrenheit)', 'C' => '°C (Celsius)'], 'condition' => ['show_weather' => 'yes']]);
    $this->add_control('days', ['label' => 'Forecast days', 'type' => Controls_Manager::SELECT, 'default' => '5', 'options' => ['0' => 'No forecast (today only)', '1' => '1 day', '2' => '2 days', '3' => '3 days', '4' => '4 days', '5' => '5 days'], 'condition' => ['show_weather' => 'yes']]);
    $this->add_control('show_place', ['label' => 'Place name', 'type' => Controls_Manager::SWITCHER, 'default' => 'yes', 'condition' => ['show_weather' => 'yes']]);
    $this->add_control('show_condition', ['label' => 'Sky (e.g. "Partly cloudy")', 'type' => Controls_Manager::SWITCHER, 'default' => 'yes', 'condition' => ['show_weather' => 'yes']]);
    $this->end_controls_section();

    $this->start_controls_section('clock', ['label' => 'Clock', 'tab' => Controls_Manager::TAB_CONTENT]);
    $this->add_control('show_clock', ['label' => 'Show the clock', 'type' => Controls_Manager::SWITCHER, 'default' => 'yes', 'description' => "Shows the visitor's own time."]);
    $this->add_control('clock24', ['label' => '24-hour clock', 'type' => Controls_Manager::SWITCHER, 'default' => '', 'condition' => ['show_clock' => 'yes']]);
    $this->add_control('show_seconds', ['label' => 'Seconds', 'type' => Controls_Manager::SWITCHER, 'default' => 'yes', 'condition' => ['show_clock' => 'yes']]);
    $this->add_control('show_date', ['label' => 'Date', 'type' => Controls_Manager::SWITCHER, 'default' => 'yes', 'condition' => ['show_clock' => 'yes']]);
    $this->add_control('show_zone', ['label' => 'Time zone', 'type' => Controls_Manager::SWITCHER, 'default' => 'yes', 'condition' => ['show_clock' => 'yes']]);
    $this->end_controls_section();

    // ---------- Style
    $bar = self::s('.info-bar');
    $this->start_controls_section('st_bar', ['label' => 'Bar', 'tab' => Controls_Manager::TAB_STYLE]);
    $this->add_control('bar_bg', ['label' => 'Background', 'type' => Controls_Manager::COLOR, 'selectors' => [$bar => '--tjew-bar-bg: {{VALUE}};']]);
    $this->add_control('bar_line1', ['label' => 'Border colour (left)', 'type' => Controls_Manager::COLOR, 'selectors' => [$bar => '--tjew-bar-l1: {{VALUE}};']]);
    $this->add_control('bar_line2', ['label' => 'Border colour (right)', 'type' => Controls_Manager::COLOR, 'selectors' => [$bar => '--tjew-bar-l2: {{VALUE}};']]);
    $this->add_control('bar_fix', ['type' => Controls_Manager::HIDDEN, 'default' => '1', 'selectors' => [$bar => 'background: linear-gradient(var(--tjew-bar-bg, var(--card, #fff)), var(--tjew-bar-bg, var(--card, #fff))) padding-box, linear-gradient(90deg, var(--tjew-bar-l1, #eb742a), var(--tjew-bar-l2, #376eb8)) border-box;']]);
    $this->add_responsive_control('bar_radius', ['label' => 'Corners', 'type' => Controls_Manager::SLIDER, 'range' => ['px' => ['min' => 0, 'max' => 40]], 'selectors' => [$bar => 'border-radius: {{SIZE}}px;']]);
    $this->add_responsive_control('bar_pad', ['label' => 'Padding', 'type' => Controls_Manager::DIMENSIONS, 'size_units' => ['px'], 'selectors' => [$bar => 'padding: {{TOP}}{{UNIT}} {{RIGHT}}{{UNIT}} {{BOTTOM}}{{UNIT}} {{LEFT}}{{UNIT}};']]);
    $this->add_responsive_control('bar_align', ['label' => 'Line up', 'type' => Controls_Manager::SELECT, 'default' => '', 'options' => ['' => 'Default (spread out)', 'flex-start' => 'Left', 'center' => 'Centre', 'flex-end' => 'Right'], 'selectors' => [$bar => 'justify-content: {{VALUE}};']]);
    $this->add_control('bar_text', ['label' => 'Text colour', 'type' => Controls_Manager::COLOR, 'selectors' => [$bar . ', ' . $bar . ' .hc-date, ' . $bar . ' .wx-mini-temp' => 'color: {{VALUE}};']]);
    $this->add_control('bar_muted', ['label' => 'Small text colour', 'type' => Controls_Manager::COLOR, 'selectors' => [$bar . ' .wx-mini-place, ' . $bar . ' .wx-mini-day > span:first-child, ' . $bar . ' .wx-mini-day small, ' . $bar . ' .hc-zone' => 'color: {{VALUE}};']]);
    $this->end_controls_section();

    $this->start_controls_section('st_clock', ['label' => 'Clock', 'tab' => Controls_Manager::TAB_STYLE]);
    $this->add_group_control(Group_Control_Typography::get_type(), ['name' => 'time_type', 'label' => 'Time – font', 'selector' => $bar . ' .hc-time']);
    $this->add_control('time_color', ['label' => 'Time – colour', 'type' => Controls_Manager::COLOR, 'selectors' => [$bar . ' .hc-time' => 'color: {{VALUE}};']]);
    $this->add_group_control(Group_Control_Typography::get_type(), ['name' => 'date_type', 'label' => 'Date – font', 'selector' => $bar . ' .hc-date']);
    $this->end_controls_section();

    $this->start_controls_section('st_wx', ['label' => 'Weather', 'tab' => Controls_Manager::TAB_STYLE]);
    $this->add_group_control(Group_Control_Typography::get_type(), ['name' => 'temp_type', 'label' => 'Temperature – font', 'selector' => $bar . ' .wx-mini-temp']);
    $this->add_control('temp_color', ['label' => 'Temperature – colour', 'type' => Controls_Manager::COLOR, 'selectors' => [$bar . ' .wx-mini-temp' => 'color: {{VALUE}};']]);
    $this->add_responsive_control('icon_size', ['label' => 'Weather icon size', 'type' => Controls_Manager::SLIDER, 'range' => ['px' => ['min' => 12, 'max' => 48]], 'selectors' => [$bar . ' .wx-mini-icon' => 'font-size: {{SIZE}}px;']]);
    $this->add_group_control(Group_Control_Typography::get_type(), ['name' => 'days_type', 'label' => 'Forecast – font', 'selector' => $bar . ' .wx-mini-day']);
    $this->add_control('days_line', ['label' => 'Divider before the forecast', 'type' => Controls_Manager::COLOR, 'selectors' => [$bar . ' .wx-mini-days' => 'border-left-color: {{VALUE}};']]);
    $this->end_controls_section();
  }

  protected function tj_opts(array $s) {
    $o = ['showWeather' => self::yes($s, 'show_weather'), 'showClock' => self::yes($s, 'show_clock'), 'clock24' => self::yes($s, 'clock24', ''),
      'showSeconds' => self::yes($s, 'show_seconds'), 'showDate' => self::yes($s, 'show_date'), 'showZone' => self::yes($s, 'show_zone'),
      'units' => ($s['units'] ?? 'F') === 'C' ? 'C' : 'F', 'days' => max(0, min(5, (int) ($s['days'] ?? 5))),
      'showPlace' => self::yes($s, 'show_place'), 'showCondition' => self::yes($s, 'show_condition')];
    if (($s['location'] ?? 'visitor') === 'fixed' && self::str($s, 'place') !== '') {
      $o['place'] = self::str($s, 'place');
      $o['fixedPlace'] = true;
      $lat = self::str($s, 'lat'); $lng = self::str($s, 'lng');
      if (is_numeric($lat) && is_numeric($lng)) { $o['lat'] = (float) $lat; $o['lng'] = (float) $lng; }
    }
    return $o;
  }
}
