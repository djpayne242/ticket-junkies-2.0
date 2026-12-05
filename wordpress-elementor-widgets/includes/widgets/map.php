<?php
if (!defined('ABSPATH')) exit;
use Elementor\Controls_Manager;
use Elementor\Group_Control_Typography;
use Elementor\Group_Control_Border;
use Elementor\Group_Control_Box_Shadow;

/** TJ Live Event Map: every live event with a map pin (follows the search and category buttons). */
class TJEW_Map extends TJEW_Widget {
  protected $tj_type = 'map';
  public function get_name() { return 'tje_map'; }
  public function get_title() { return 'TJ Live Event Map'; }
  public function get_icon() { return 'eicon-google-maps'; }
  public function get_keywords() { return ['map', 'location', 'pins', 'event', 'ticket junkies']; }

  protected function register_controls() {
    $this->start_controls_section('content', ['label' => 'Map', 'tab' => Controls_Manager::TAB_CONTENT]);
    $this->add_control('show_title', ['label' => 'Heading', 'type' => Controls_Manager::SWITCHER, 'default' => 'yes']);
    $this->add_control('title', ['label' => 'Heading wording', 'type' => Controls_Manager::TEXT, 'default' => '', 'placeholder' => '🗺️ Live Events on the Map', 'label_block' => true, 'condition' => ['show_title' => 'yes'], 'description' => 'Empty = the title from the TicketJunkies Admin Panel.']);
    $this->add_control('title_filtered', ['label' => 'Heading while searching', 'type' => Controls_Manager::TEXT, 'default' => '🗺️ These events on the map', 'label_block' => true, 'condition' => ['show_title' => 'yes']]);
    $cats = ['' => 'Follow the search and category buttons'];
    foreach (self::categories() as $c) $cats[$c] = 'Only ' . $c;
    $this->add_control('category', ['label' => 'Events shown', 'type' => Controls_Manager::SELECT, 'options' => $cats, 'default' => '']);
    $this->end_controls_section();

    $this->start_controls_section('where', ['label' => 'Location & zoom', 'tab' => Controls_Manager::TAB_CONTENT]);
    $this->add_control('center', ['label' => 'Start the map at', 'type' => Controls_Manager::SELECT, 'default' => 'visitor', 'options' => ['visitor' => "The visitor's area (automatic)", 'fixed' => 'A fixed place']]);
    $this->add_control('place', ['label' => 'Place', 'type' => Controls_Manager::TEXT, 'default' => '', 'placeholder' => 'Nassau, Bahamas', 'label_block' => true, 'condition' => ['center' => 'fixed']]);
    $this->add_control('lat', ['label' => 'Latitude (optional)', 'type' => Controls_Manager::TEXT, 'default' => '', 'condition' => ['center' => 'fixed']]);
    $this->add_control('lng', ['label' => 'Longitude (optional)', 'type' => Controls_Manager::TEXT, 'default' => '', 'condition' => ['center' => 'fixed']]);
    $this->add_control('fit', ['label' => 'Zoom to show all events', 'type' => Controls_Manager::SWITCHER, 'default' => 'yes', 'description' => 'Off = the map stays on the start place at the zoom level below.']);
    $this->add_control('zoom', ['label' => 'Zoom level', 'type' => Controls_Manager::SLIDER, 'range' => ['px' => ['min' => 3, 'max' => 18]], 'default' => ['size' => '', 'unit' => 'px'], 'description' => '3 = whole region, 18 = street. With "Zoom to show all events" on, this is the closest it zooms in. Empty = automatic.']);
    $this->end_controls_section();

    $this->start_controls_section('look', ['label' => 'Map appearance', 'tab' => Controls_Manager::TAB_CONTENT]);
    $this->add_control('map_type', ['label' => 'Map style', 'type' => Controls_Manager::SELECT, 'default' => '', 'options' => ['' => "Visitor's last choice (starts on Road)", 'road' => 'Road', 'satellite' => 'Satellite', 'hybrid' => 'Satellite with labels', 'terrain' => 'Terrain']]);
    $this->add_control('show_types', ['label' => 'Map style buttons', 'type' => Controls_Manager::SWITCHER, 'default' => 'yes']);
    $this->add_control('show_search', ['label' => 'Search box on the map', 'type' => Controls_Manager::SWITCHER, 'default' => 'yes']);
    $this->end_controls_section();

    // ---------- Style
    $map = self::s('.events-map');
    $this->start_controls_section('st_map', ['label' => 'Map box', 'tab' => Controls_Manager::TAB_STYLE]);
    $this->add_responsive_control('height', ['label' => 'Height', 'type' => Controls_Manager::SLIDER, 'size_units' => ['px', 'vh'], 'range' => ['px' => ['min' => 200, 'max' => 1000], 'vh' => ['min' => 20, 'max' => 100]], 'selectors' => [$map => 'height: {{SIZE}}{{UNIT}} !important;']]);
    $this->add_responsive_control('radius', ['label' => 'Corners', 'type' => Controls_Manager::SLIDER, 'range' => ['px' => ['min' => 0, 'max' => 50]], 'selectors' => [$map => 'border-radius: {{SIZE}}px;']]);
    $this->add_group_control(Group_Control_Border::get_type(), ['name' => 'border', 'label' => 'Border', 'selector' => $map]);
    $this->add_group_control(Group_Control_Box_Shadow::get_type(), ['name' => 'shadow', 'label' => 'Shadow', 'selector' => $map]);
    $this->end_controls_section();

    $this->start_controls_section('st_pins', ['label' => 'Event markers', 'tab' => Controls_Manager::TAB_STYLE]);
    $this->add_control('pin_color', ['label' => 'Marker colour', 'type' => Controls_Manager::COLOR, 'description' => 'Empty = each category\'s own colour.']);
    $this->add_control('pin_size', ['label' => 'Marker size', 'type' => Controls_Manager::SLIDER, 'range' => ['px' => ['min' => 0.6, 'max' => 1.8, 'step' => 0.05]], 'selectors' => [self::s('.tj-pin') => 'transform: rotate(-45deg) scale({{SIZE}});']]);
    $this->add_control('pin_line', ['label' => 'Marker outline', 'type' => Controls_Manager::COLOR, 'selectors' => [self::s('.tj-pin') => 'border-color: {{VALUE}};']]);
    $this->c_note('pin_note', 'Size and outline apply to the standard map. With a Google Maps key set, Google draws round markers in the marker colour.');
    $this->end_controls_section();

    $this->start_controls_section('st_head', ['label' => 'Heading', 'tab' => Controls_Manager::TAB_STYLE]);
    $this->c_text_style('head', 'Heading', self::s('.map-section .section-head h2'));
    $this->c_text_style('hint', 'Small text', self::s('.map-section .tj-map-count'));
    $this->end_controls_section();
  }

  protected function tj_opts(array $s) {
    $z = (int) ($s['zoom']['size'] ?? 0);
    $o = ['showTitle' => self::yes($s, 'show_title'), 'title' => self::str($s, 'title'), 'titleFiltered' => self::str($s, 'title_filtered'), 'category' => self::str($s, 'category'),
      'zoom' => $z >= 3 && $z <= 18 ? $z : 0, 'fit' => self::yes($s, 'fit'), 'mapType' => in_array($s['map_type'] ?? '', ['road', 'satellite', 'hybrid', 'terrain'], true) ? $s['map_type'] : '',
      'showTypes' => self::yes($s, 'show_types'), 'showSearch' => self::yes($s, 'show_search'), 'pinColor' => sanitize_hex_color((string) ($s['pin_color'] ?? '')) ?: (preg_match('/^(rgba?|hsla?)\([\d\s.,%]+\)$/', (string) ($s['pin_color'] ?? '')) ? (string) $s['pin_color'] : '')];
    if (($s['center'] ?? 'visitor') === 'fixed') {
      $o['centerMode'] = 'fixed';
      $o['place'] = self::str($s, 'place');
      if (is_numeric(self::str($s, 'lat')) && is_numeric(self::str($s, 'lng'))) { $o['lat'] = (float) $s['lat']; $o['lng'] = (float) $s['lng']; }
    }
    return $o;
  }
}
