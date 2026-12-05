<?php
if (!defined('ABSPATH')) exit;
use Elementor\Controls_Manager;
use Elementor\Group_Control_Typography;
use Elementor\Group_Control_Border;
use Elementor\Group_Control_Box_Shadow;

/** TJ Event Grid: live event cards from the TicketJunkies event database (follows the search and category buttons). */
class TJEW_Grid extends TJEW_Widget {
  protected $tj_type = 'grid';
  const PARTS = ['date' => 'Date & time', 'venue' => 'Venue & city', 'organizer' => 'Organizer', 'countdown' => 'Countdown clock', 'price' => 'Price', 'button' => 'Ticket button', 'category' => 'Category tag', 'share' => 'Share button'];
  public function get_name() { return 'tje_grid'; }
  public function get_title() { return 'TJ Event Grid'; }
  public function get_icon() { return 'eicon-posts-grid'; }
  public function get_keywords() { return ['events', 'grid', 'cards', 'listing', 'tickets', 'ticket junkies']; }

  protected function register_controls() {
    // ---------- Content
    $this->start_controls_section('query', ['label' => 'Events', 'tab' => Controls_Manager::TAB_CONTENT]);
    $cats = ['' => 'Follow the search and category buttons'];
    foreach (self::categories() as $c) $cats[$c] = 'Only ' . $c;
    $this->add_control('category', ['label' => 'Events shown', 'type' => Controls_Manager::SELECT, 'options' => $cats, 'default' => '']);
    $this->add_control('sort', ['label' => 'Order', 'type' => Controls_Manager::SELECT, 'default' => '', 'options' => ['' => 'Soonest first (standard)', 'date_desc' => 'Latest date first', 'featured' => 'Featured events first', 'price' => 'Cheapest first', 'price_desc' => 'Most expensive first', 'title' => 'Name A → Z']]);
    $this->add_control('limit', ['label' => 'Number of events', 'type' => Controls_Manager::NUMBER, 'default' => 0, 'min' => 0, 'max' => 200, 'description' => '0 = all upcoming events.']);
    $this->add_control('per_page', ['label' => 'Events per page', 'type' => Controls_Manager::NUMBER, 'default' => 0, 'min' => 0, 'max' => 100, 'description' => 'Shows this many first, with a "Show more" button for the rest. 0 = show them all at once.']);
    $this->add_control('more_text', ['label' => '"Show more" wording', 'type' => Controls_Manager::TEXT, 'default' => 'Show more events']);
    $this->c_note('data_note', 'Events, dates, prices and tickets come straight from the TicketJunkies event system. Add or change events in the Organizer or Admin dashboards, not here.');
    $this->end_controls_section();

    $this->start_controls_section('layout', ['label' => 'Layout', 'tab' => Controls_Manager::TAB_CONTENT]);
    $this->add_responsive_control('columns', ['label' => 'Columns', 'type' => Controls_Manager::SELECT, 'default' => '', 'options' => ['' => 'Automatic', '1' => '1', '2' => '2', '3' => '3', '4' => '4', '5' => '5', '6' => '6'],
      'selectors' => [self::s('.grid.ev-view-grid') => 'grid-template-columns: repeat({{VALUE}}, minmax(0, 1fr)) !important;'], 'description' => 'Set different numbers for computer, tablet and phone with the device icon.']);
    $this->add_control('style_switch', ['label' => 'Grid / list buttons for visitors', 'type' => Controls_Manager::SWITCHER, 'default' => 'yes']);
    $this->add_control('view', ['label' => 'Card layout', 'type' => Controls_Manager::SELECT, 'default' => 'grid', 'options' => ['grid' => 'Grid of cards', 'large' => 'Large cards', 'list' => 'List (picture beside the text)'], 'condition' => ['style_switch' => '']]);
    $this->end_controls_section();

    $this->start_controls_section('card', ['label' => 'Card content', 'tab' => Controls_Manager::TAB_CONTENT]);
    foreach (self::PARTS as $k => $l) $this->add_control('show_' . $k, ['label' => $l, 'type' => Controls_Manager::SWITCHER, 'default' => 'yes']);
    $this->add_control('btn_text', ['label' => 'Ticket button wording', 'type' => Controls_Manager::TEXT, 'default' => 'Get tickets →', 'separator' => 'before', 'condition' => ['show_button' => 'yes']]);
    $this->add_control('view_text', ['label' => 'Button when tickets are not on sale', 'type' => Controls_Manager::TEXT, 'default' => 'View event', 'condition' => ['show_button' => 'yes']]);
    $this->end_controls_section();

    $this->start_controls_section('head', ['label' => 'Heading', 'tab' => Controls_Manager::TAB_CONTENT]);
    $this->add_control('show_title', ['label' => 'Heading', 'type' => Controls_Manager::SWITCHER, 'default' => 'yes']);
    $this->add_control('title', ['label' => 'Heading wording', 'type' => Controls_Manager::TEXT, 'default' => '', 'placeholder' => 'Upcoming Events', 'label_block' => true, 'condition' => ['show_title' => 'yes'], 'description' => 'Empty = the title from the TicketJunkies Admin Panel.']);
    $this->add_control('title_filtered', ['label' => 'Heading while searching', 'type' => Controls_Manager::TEXT, 'default' => 'Search results', 'condition' => ['show_title' => 'yes']]);
    $this->add_control('show_count', ['label' => 'Number of events', 'type' => Controls_Manager::SWITCHER, 'default' => 'yes', 'condition' => ['show_title' => 'yes']]);
    $this->add_control('empty_title', ['label' => 'No events – title', 'type' => Controls_Manager::TEXT, 'default' => 'No events found', 'separator' => 'before']);
    $this->add_control('empty_text', ['label' => 'No events – text', 'type' => Controls_Manager::TEXT, 'default' => 'Try another search or category.', 'label_block' => true]);
    $this->end_controls_section();

    // ---------- Style
    $card = self::s('.grid .card');
    $this->start_controls_section('st_grid', ['label' => 'Grid', 'tab' => Controls_Manager::TAB_STYLE]);
    $this->add_responsive_control('gap', ['label' => 'Space between cards', 'type' => Controls_Manager::SLIDER, 'range' => ['px' => ['min' => 0, 'max' => 80]], 'selectors' => [self::s('.grid') => 'gap: {{SIZE}}px;']]);
    $this->end_controls_section();

    $this->start_controls_section('st_card', ['label' => 'Card', 'tab' => Controls_Manager::TAB_STYLE]);
    $this->add_control('card_bg', ['label' => 'Background', 'type' => Controls_Manager::COLOR, 'selectors' => [$card => 'background: {{VALUE}};']]);
    $this->add_group_control(Group_Control_Border::get_type(), ['name' => 'card_border', 'label' => 'Border', 'selector' => $card]);
    $this->add_responsive_control('card_radius', ['label' => 'Corners', 'type' => Controls_Manager::SLIDER, 'range' => ['px' => ['min' => 0, 'max' => 50]], 'selectors' => [$card => 'border-radius: {{SIZE}}px;']]);
    $this->add_group_control(Group_Control_Box_Shadow::get_type(), ['name' => 'card_shadow', 'label' => 'Shadow', 'selector' => $card]);
    $this->add_responsive_control('card_pad', ['label' => 'Text padding', 'type' => Controls_Manager::DIMENSIONS, 'size_units' => ['px'], 'selectors' => [self::s('.grid .card-body') => 'padding: {{TOP}}{{UNIT}} {{RIGHT}}{{UNIT}} {{BOTTOM}}{{UNIT}} {{LEFT}}{{UNIT}};']]);
    $this->add_responsive_control('card_lines', ['label' => 'Space between lines', 'type' => Controls_Manager::SLIDER, 'range' => ['px' => ['min' => 0, 'max' => 24]], 'selectors' => [self::s('.grid .card-body') => 'gap: {{SIZE}}px;']]);
    $this->add_control('lift', ['label' => 'When pointed at', 'type' => Controls_Manager::SELECT, 'default' => 'lift', 'options' => ['lift' => 'Card lifts up', 'still' => 'Card stays still'], 'selectors_dictionary' => ['lift' => 'translateY(-3px)', 'still' => 'none'], 'selectors' => [$card . ':hover' => 'transform: {{VALUE}};']]);
    $this->end_controls_section();

    $this->start_controls_section('st_img', ['label' => 'Event image', 'tab' => Controls_Manager::TAB_STYLE]);
    $this->add_responsive_control('ratio', ['label' => 'Shape', 'type' => Controls_Manager::SELECT, 'default' => '', 'options' => ['' => 'Standard (16:9)', '21/9' => 'Wide (21:9)', '16/9' => '16:9', '4/3' => '4:3', '1/1' => 'Square', '3/4' => 'Tall (3:4)', '4/5' => 'Flyer (4:5)'],
      'selectors' => [self::s('.grid:not(.ev-view-list) .card > .cover') => 'aspect-ratio: {{VALUE}};']]);
    $this->add_responsive_control('img_h', ['label' => 'Fixed height (instead of shape)', 'type' => Controls_Manager::SLIDER, 'size_units' => ['px'], 'range' => ['px' => ['min' => 80, 'max' => 600]], 'selectors' => [self::s('.grid:not(.ev-view-list) .card > .cover') => 'aspect-ratio: auto; height: {{SIZE}}px;']]);
    $this->add_control('img_fit', ['label' => 'Picture fit', 'type' => Controls_Manager::SELECT, 'default' => '', 'options' => ['' => 'Fill the space (may crop)', 'contain' => 'Show the whole picture'], 'selectors' => [self::s('.grid .card .cover-img') => 'object-fit: {{VALUE}};']]);
    $this->add_control('img_bg', ['label' => 'Background behind the picture', 'type' => Controls_Manager::COLOR, 'selectors' => [self::s('.grid .card .cover.has-img') => 'background: {{VALUE}};']]);
    $this->end_controls_section();

    $this->start_controls_section('st_text', ['label' => 'Card text', 'tab' => Controls_Manager::TAB_STYLE]);
    $this->c_text_style('title', 'Event name', self::s('.grid .card-body h3'));
    $this->c_text_style('date', 'Date', self::s('.grid .card-date'));
    $this->c_text_style('meta', 'Venue & organizer', self::s('.grid .card-body > .muted'));
    $this->c_text_style('price', 'Price', self::s('.grid .card-buy .price'));
    $this->add_control('divider', ['label' => 'Line above the price', 'type' => Controls_Manager::COLOR, 'selectors' => [self::s('.grid .card-buy') => 'border-top-color: {{VALUE}};']]);
    $this->end_controls_section();

    $this->start_controls_section('st_btn', ['label' => 'Ticket button', 'tab' => Controls_Manager::TAB_STYLE]);
    $this->c_button_style('btn', self::s('.grid .card .card-get:not(.off)'), self::s('.grid .card:hover .card-get:not(.off)'));
    $this->end_controls_section();

    $this->start_controls_section('st_head', ['label' => 'Heading', 'tab' => Controls_Manager::TAB_STYLE]);
    $this->c_text_style('head', 'Heading', self::s('.ev-head h2'));
    $this->c_text_style('count', 'Number of events', self::s('.ev-head .tj-count'));
    $this->end_controls_section();

    $this->start_controls_section('st_more', ['label' => '"Show more" button', 'tab' => Controls_Manager::TAB_STYLE, 'condition' => ['per_page!' => [0, '0', '']]]);
    $this->c_button_style('more', self::s('.ev-more .ev-more-btn'));
    $this->end_controls_section();
  }

  protected function tj_opts(array $s) {
    $hide = [];
    foreach (array_keys(self::PARTS) as $k) if (!self::yes($s, 'show_' . $k)) $hide[] = $k;
    $sort = (string) ($s['sort'] ?? '');
    return ['showTitle' => self::yes($s, 'show_title'), 'title' => self::str($s, 'title'), 'titleFiltered' => self::str($s, 'title_filtered'), 'category' => self::str($s, 'category'),
      'showCount' => self::yes($s, 'show_count'), 'limit' => max(0, (int) ($s['limit'] ?? 0)), 'perPage' => max(0, (int) ($s['per_page'] ?? 0)), 'moreText' => self::str($s, 'more_text'),
      'sort' => in_array($sort, ['date_desc', 'featured', 'price', 'price_desc', 'title'], true) ? $sort : '',
      'styleSwitch' => self::yes($s, 'style_switch'), 'view' => in_array($s['view'] ?? 'grid', ['grid', 'large', 'list'], true) ? $s['view'] : 'grid', 'hide' => $hide,
      'btnText' => self::str($s, 'btn_text'), 'viewText' => self::str($s, 'view_text'), 'emptyTitle' => self::str($s, 'empty_title'), 'emptyText' => self::str($s, 'empty_text'),
      // the Ticket Generator, flyer slider, expired events, venues and cities are their own widgets on the page
      'ticketgen' => false, 'slider' => false, 'past' => false, 'venues' => false, 'cities' => false];
  }
}
