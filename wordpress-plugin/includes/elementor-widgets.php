<?php if (!defined('ABSPATH')) exit;

use Elementor\Controls_Manager;
use Elementor\Group_Control_Typography;
use Elementor\Group_Control_Box_Shadow;

/** Shared base: style controls that re-color / re-type any TicketJunkies widget */
abstract class TJ_Widget_Base extends \Elementor\Widget_Base {
  protected $tj_type = 'grid';
  public function get_categories() { return ['ticketjunkies']; }
  public function get_keywords() { return ['ticket', 'event', 'ticketjunkies']; }
  public function get_style_depends() { return ['tj']; }
  public function get_script_depends() { return ['tj-app']; }
  protected function is_dynamic_content(): bool { return true; }

  /** Content-tab controls for the widget (override) */
  protected function tj_content_controls() {}

  /** Options passed to the front-end widget (override) */
  protected function tj_opts(array $s) { return []; }

  protected function register_controls() {
    $this->start_controls_section('tj_content', ['label' => 'Content', 'tab' => Controls_Manager::TAB_CONTENT]);
    $this->tj_content_controls();
    $this->add_control('tj_help', ['type' => Controls_Manager::RAW_HTML, 'raw' => '<small>Live TicketJunkies content. Colors follow <b>Site Settings → Global Colors</b> (Primary = blue, Secondary = green, Accent = orange) unless you override them in the Style tab.</small>', 'content_classes' => 'elementor-descriptor']);
    $this->end_controls_section();

    $this->start_controls_section('tj_colors', ['label' => 'Colors', 'tab' => Controls_Manager::TAB_STYLE]);
    $vars = [
      'blue' => ['Primary / links (blue)', '--blue'], 'orange' => ['Main buttons (orange)', '--orange'], 'green' => ['Success (green)', '--green'],
      'ink' => ['Text', '--ink'], 'muted' => ['Secondary text', '--muted'], 'card' => ['Card / panel background', '--card'],
      'line' => ['Borders & lines', '--line'], 'bg' => ['Soft background', '--bg'],
    ];
    foreach ($vars as $k => $v) {
      $this->add_control('tj_c_' . $k, ['label' => $v[0], 'type' => Controls_Manager::COLOR, 'selectors' => ['{{WRAPPER}} .tj-root' => $v[1] . ': {{VALUE}};']]);
    }
    $this->end_controls_section();

    $this->start_controls_section('tj_type', ['label' => 'Typography', 'tab' => Controls_Manager::TAB_STYLE]);
    $this->add_group_control(Group_Control_Typography::get_type(), ['name' => 'tj_body', 'label' => 'Body text', 'selector' => '{{WRAPPER}} .tj-root']);
    $this->add_group_control(Group_Control_Typography::get_type(), ['name' => 'tj_heads', 'label' => 'Headings', 'selector' => '{{WRAPPER}} .tj-root h1, {{WRAPPER}} .tj-root h2, {{WRAPPER}} .tj-root h3']);
    $this->add_control('tj_head_color', ['label' => 'Heading color', 'type' => Controls_Manager::COLOR, 'selectors' => ['{{WRAPPER}} .tj-root h1, {{WRAPPER}} .tj-root h2, {{WRAPPER}} .tj-root h3' => 'color: {{VALUE}};']]);
    $this->end_controls_section();

    $this->start_controls_section('tj_shape', ['label' => 'Buttons & cards', 'tab' => Controls_Manager::TAB_STYLE]);
    $this->add_group_control(Group_Control_Typography::get_type(), ['name' => 'tj_btn', 'label' => 'Button text', 'selector' => '{{WRAPPER}} .tj-root .btn']);
    $this->add_responsive_control('tj_btn_radius', ['label' => 'Button corners', 'type' => Controls_Manager::SLIDER, 'size_units' => ['px'], 'range' => ['px' => ['min' => 0, 'max' => 40]], 'selectors' => ['{{WRAPPER}} .tj-root .btn' => 'border-radius: {{SIZE}}{{UNIT}};']]);
    $this->add_responsive_control('tj_radius', ['label' => 'Card corners', 'type' => Controls_Manager::SLIDER, 'size_units' => ['px'], 'range' => ['px' => ['min' => 0, 'max' => 40]], 'selectors' => ['{{WRAPPER}} .tj-root' => '--radius: {{SIZE}}{{UNIT}};']]);
    $this->add_group_control(Group_Control_Box_Shadow::get_type(), ['name' => 'tj_card_shadow', 'label' => 'Card shadow', 'selector' => '{{WRAPPER}} .tj-root .card, {{WRAPPER}} .tj-root .panel, {{WRAPPER}} .tj-root .stat, {{WRAPPER}} .tj-root .table-wrap']);
    $this->end_controls_section();
    $this->tj_extra_style_controls();
  }
  protected function tj_extra_style_controls() {}

  protected function render() {
    echo TJ_Frontend::widget_html($this->tj_type, $this->tj_opts($this->get_settings_for_display())); // phpcs:ignore
  }
}

/** Full "screen" widgets: event page, checkout, dashboards, admin … */
abstract class TJ_Screen_Widget extends TJ_Widget_Base {
  protected $tj_type = 'screen';
  protected $tj_screen = 'event';
  protected $tj_desc = '';
  public function get_icon() { return 'eicon-site-identity'; }
  protected function tj_content_controls() {
    $this->add_control('tj_info', ['type' => Controls_Manager::RAW_HTML, 'raw' => '<div style="line-height:1.5">' . esc_html($this->tj_desc) . '<br><br><small>Only one of these "screen" widgets can be placed on a page. Add any Elementor widgets (headings, images, text, banners) around it.</small></div>']);
  }
  protected function tj_opts(array $s) { return ['screen' => $this->tj_screen]; }
}
/** "Sections" controls for the Complete Homepage and Event Details widgets (same choices as Admin → Settings → Page sections) */
trait TJ_Sections_Controls {
  public static function tj_section_defs() {
    return [
      'home' => ['bar' => ['🕒 Clock & weather bar'], 'hero' => ['🔎 Big search box', 'Get your ticket fix.', 'Discover the hottest parties, concerts, comedy shows and festivals — or launch your own event and start selling tickets in minutes.'],
        'chips' => ['🏷️ Category buttons'], 'map' => ['🗺️ Events map', '🗺️ Live Events on the Map'], 'calendar' => ['📅 Calendar', '📅 Calendar of Events'], 'events' => ['🎟️ Upcoming events', 'Upcoming Events'], 'ticketgen' => ['🖨️ Ticket Generator', '🎟️ Ticket Generator', 'Promoter, party-goer or just visiting? Order real, physical tickets, printed and designed your way. Every ticket gets its own unique QR code and is security protected, so copies get caught at the door. Scan them in seconds with the TicketJunkies Ticket Scanner.'],
        'town' => ['📍 What\'s happening in your town'],
        'seating' => ['💺 Seated events', '💺 Sell Seated Events', 'Theatres, galas, comedy clubs, arenas and lounges: let every guest pick their exact seat. Build your seat map in minutes. Draw it yourself, or upload your venue\'s floor plan and fill it with seats.', '💺 Create a seated event'],
        'slider' => ['🎞️ Flyer slider'], 'past' => ['⏮️ Expired events', '⏮️ Expired Events'], 'venues' => ['🏛️ Venues', '📍 Venues'], 'cities' => ['🏙️ Popular cities', '🏙️ Popular Cities'], 'promo' => ['📣 "Sell tickets here" band', 'Throw events? Sell tickets here.', 'Create your event page, set ticket types and prices, track sales and check guests in at the door.', "Start selling — it's free"]],
      'event' => ['weather' => ['🌤️ Weather forecast'], 'about' => ['📝 About this event', 'About This Event'], 'organizers' => ['🎤 Organizers', 'Organizers'], 'venue' => ['📍 Venue map', '📍 Venue & Directions'], 'slider' => ['🎞️ Flyer slider (always at the bottom)'], 'similar' => ['🔁 Similar events (always last)', 'Similar Events']],
    ];
  }
  protected function tj_content_controls() {
    parent::tj_content_controls();
    $defs = self::tj_section_defs()[$this->tj_kind];
    $this->add_control('use_site', ['label' => 'Use the settings from Admin → Settings → Page sections', 'type' => Controls_Manager::SWITCHER, 'default' => 'yes', 'separator' => 'before',
      'description' => 'Switch off to give this page its own sections: drag them into any order, hide them and change their titles.']);
    $rep = new \Elementor\Repeater();
    $opts = []; foreach ($defs as $k => $d) $opts[$k] = $d[0];
    $rep->add_control('k', ['label' => 'Section', 'type' => Controls_Manager::SELECT, 'options' => $opts, 'default' => array_key_first($opts)]);
    $rep->add_control('on', ['label' => 'Show', 'type' => Controls_Manager::SWITCHER, 'default' => 'yes']);
    $rep->add_control('title', ['label' => 'Title', 'type' => Controls_Manager::TEXT, 'default' => '', 'description' => 'Empty = the original title. Not used by sections without a title.']);
    $rep->add_control('text', ['label' => 'Text', 'type' => Controls_Manager::TEXTAREA, 'default' => '', 'rows' => 2, 'condition' => ['k' => ['hero', 'promo', 'ticketgen', 'seating']]]);
    $rep->add_control('button', ['label' => 'Button text', 'type' => Controls_Manager::TEXT, 'default' => '', 'condition' => ['k' => ['promo', 'ticketgen', 'seating']]]);
    $rows = []; foreach ($defs as $k => $d) $rows[] = ['k' => $k, 'on' => 'yes', 'title' => '', 'text' => '', 'button' => ''];
    $this->add_control('sections', ['label' => 'Sections (drag to change the order)', 'type' => Controls_Manager::REPEATER, 'fields' => $rep->get_controls(), 'default' => $rows,
      'title_field' => '{{{ ({' . implode(',', array_map(function ($k, $d) { return wp_json_encode($k) . ':' . wp_json_encode($d[0]); }, array_keys($defs), $defs)) . '})[k] || k }}}{{{ on === "yes" ? "" : " (hidden)" }}}',
      'prevent_empty' => false, 'condition' => ['use_site!' => 'yes']]);
  }
  protected function tj_opts(array $s) {
    $o = ['screen' => $this->tj_screen];
    if (($s['use_site'] ?? 'yes') === 'yes' || empty($s['sections']) || !is_array($s['sections'])) return $o;
    $list = [];
    foreach ($s['sections'] as $r) {
      if (empty($r['k'])) continue;
      $x = ['k' => (string) $r['k'], 'on' => ($r['on'] ?? 'yes') === 'yes'];
      foreach (['title', 'text', 'button'] as $f) if (isset($r[$f]) && $r[$f] !== '') $x[$f] = (string) $r[$f];
      $list[] = $x;
    }
    $o['sections'] = [$this->tj_kind => $list];
    return $o;
  }
}

class TJ_W_Event extends TJ_Screen_Widget { protected $tj_screen = 'event'; protected $tj_desc = 'Event details: flyer, date, venue map, weather forecast, share buttons and the ticket picker with "Continue to checkout".';
  use TJ_Sections_Controls; protected $tj_kind = 'event';
  public function get_name() { return 'tj_event'; } public function get_title() { return 'TJ Event Details & Tickets'; } public function get_icon() { return 'eicon-calendar'; } }
class TJ_W_Checkout extends TJ_Screen_Widget { protected $tj_screen = 'checkout'; protected $tj_desc = 'Checkout page: attendee first & last name, contact details, payment, robot check and order summary. Visitors must create an account or log in first. Also shows the "You\'re going!" confirmation.';
  public function get_name() { return 'tj_checkout'; } public function get_title() { return 'TJ Checkout'; } public function get_icon() { return 'eicon-cart'; } }
class TJ_W_Tickets extends TJ_Screen_Widget { protected $tj_screen = 'tickets'; protected $tj_desc = 'Attendee dashboard: upcoming & past tickets with QR codes, PDF download, resend by email/text and purchase history.';
  public function get_name() { return 'tj_tickets'; } public function get_title() { return 'TJ My Ticket Dashboard'; } public function get_icon() { return 'eicon-person'; } }
class TJ_W_Organizer extends TJ_Screen_Widget { protected $tj_screen = 'organizer'; protected $tj_desc = 'Organizer area: my events, create/edit events and ticket types, attendees, complimentary tickets, door check-in with QR scanner and sales reports.';
  public function get_name() { return 'tj_organizer'; } public function get_title() { return 'TJ Organizer Dashboard'; } public function get_icon() { return 'eicon-dashboard'; } }
class TJ_W_Admin extends TJ_Screen_Widget { protected $tj_screen = 'admin'; protected $tj_desc = 'Site admin panel: overview, users, events, orders & refunds, reports, emails & texts and settings. Only administrators can open it.';
  public function get_name() { return 'tj_admin'; } public function get_title() { return 'TJ Admin Panel'; } public function get_icon() { return 'eicon-lock-user'; } }
class TJ_W_Login extends TJ_Screen_Widget { protected $tj_screen = 'login'; protected $tj_desc = 'Log in form for attendees, organizers and admins.';
  public function get_name() { return 'tj_login'; } public function get_title() { return 'TJ Log In Form'; } public function get_icon() { return 'eicon-lock'; } }
class TJ_W_Register extends TJ_Screen_Widget { protected $tj_screen = 'register'; protected $tj_desc = 'Create-account form (attendee or organizer) with robot check.';
  public function get_name() { return 'tj_register'; } public function get_title() { return 'TJ Create Account Form'; } public function get_icon() { return 'eicon-person'; } }
class TJ_W_Ticket extends TJ_Screen_Widget { protected $tj_screen = 'ticket'; protected $tj_desc = 'Ticket viewer opened from the links in ticket emails and texts (big QR codes + PDF download).';
  public function get_name() { return 'tj_ticket'; } public function get_title() { return 'TJ Ticket Viewer'; } public function get_icon() { return 'eicon-barcode'; } }
class TJ_W_Scanner extends TJ_Screen_Widget { protected $tj_screen = 'scanner'; protected $tj_desc = 'Door Scanner for organizers: pick the event, scan ticket QR codes with the phone camera, see who is checked in and who is not, search attendees and keep a typed-in guest list. Only organizers and admins can use it.';
  public function get_name() { return 'tj_scanner'; } public function get_title() { return 'TJ Door Scanner'; } public function get_icon() { return 'eicon-camera'; } }
class TJ_W_Home extends TJ_Screen_Widget { protected $tj_screen = 'home'; protected $tj_desc = 'The complete original homepage in one block (hero, search, weather & clock, categories, map, events). Prefer the separate widgets for full Elementor control.';
  use TJ_Sections_Controls; protected $tj_kind = 'home';
  public function get_name() { return 'tj_home'; } public function get_title() { return 'TJ Complete Homepage'; } public function get_icon() { return 'eicon-home'; } }

/** Homepage building blocks */
class TJ_W_Search extends TJ_Widget_Base { protected $tj_type = 'search';
  public function get_name() { return 'tj_search'; } public function get_title() { return 'TJ Event Search Bar'; } public function get_icon() { return 'eicon-search'; }
  protected function tj_content_controls() {
    $this->add_control('placeholder', ['label' => 'Placeholder', 'type' => Controls_Manager::TEXT, 'default' => 'Search events, venues, organizers…']);
    $this->add_control('button', ['label' => 'Button text', 'type' => Controls_Manager::TEXT, 'default' => 'Search']);
    $this->add_control('show_category', ['label' => 'Category dropdown', 'type' => Controls_Manager::SWITCHER, 'default' => 'yes']);
  }
  protected function tj_extra_style_controls() {
    $this->start_controls_section('tj_box', ['label' => 'Search box', 'tab' => Controls_Manager::TAB_STYLE]);
    $this->add_control('box_bg', ['label' => 'Box background', 'type' => Controls_Manager::COLOR, 'selectors' => ['{{WRAPPER}} .search' => 'background: {{VALUE}};']]);
    $this->add_responsive_control('box_radius', ['label' => 'Box corners', 'type' => Controls_Manager::SLIDER, 'range' => ['px' => ['min' => 0, 'max' => 40]], 'selectors' => ['{{WRAPPER}} .search' => 'border-radius: {{SIZE}}px;']]);
    $this->end_controls_section();
  }
  protected function tj_opts(array $s) { return ['placeholder' => $s['placeholder'] ?? '', 'button' => $s['button'] ?? '', 'showCategory' => ($s['show_category'] ?? 'yes') === 'yes']; }
}
class TJ_W_Chips extends TJ_Widget_Base { protected $tj_type = 'chips';
  public function get_name() { return 'tj_chips'; } public function get_title() { return 'TJ Category Buttons'; } public function get_icon() { return 'eicon-tags'; }
  protected function tj_content_controls() { $this->add_control('all_label', ['label' => '"All" button text', 'type' => Controls_Manager::TEXT, 'default' => 'All']); }
  protected function tj_opts(array $s) { return ['allLabel' => $s['all_label'] ?? 'All']; }
}
abstract class TJ_Listing_Widget extends TJ_Widget_Base {
  protected function listing_controls($title, $filtered) {
    $this->add_control('show_title', ['label' => 'Show heading', 'type' => Controls_Manager::SWITCHER, 'default' => 'yes']);
    $this->add_control('title', ['label' => 'Heading', 'type' => Controls_Manager::TEXT, 'default' => '', 'placeholder' => $title, 'description' => 'Leave empty to use the title from Admin → Settings → Page sections.', 'condition' => ['show_title' => 'yes']]);
    $this->add_control('title_filtered', ['label' => 'Heading when searching', 'type' => Controls_Manager::TEXT, 'default' => $filtered, 'condition' => ['show_title' => 'yes']]);
    $cats = ['' => 'Follow the search / category buttons'];
    foreach (TJ_Store::$CATEGORIES as $c) $cats[$c] = 'Only ' . $c;
    $this->add_control('category', ['label' => 'Events shown', 'type' => Controls_Manager::SELECT, 'options' => $cats, 'default' => '']);
  }
}
class TJ_W_Grid extends TJ_Listing_Widget { protected $tj_type = 'grid';
  public function get_name() { return 'tj_grid'; } public function get_title() { return 'TJ Events Grid'; } public function get_icon() { return 'eicon-posts-grid'; }
  protected function tj_content_controls() {
    $this->listing_controls('Upcoming Events', 'Search results');
    $this->add_control('show_count', ['label' => 'Show event count', 'type' => Controls_Manager::SWITCHER, 'default' => 'yes']);
    $this->add_control('limit', ['label' => 'Max events (0 = all)', 'type' => Controls_Manager::NUMBER, 'default' => 0, 'min' => 0]);
    $this->add_control('columns', ['label' => 'Columns (0 = automatic)', 'type' => Controls_Manager::NUMBER, 'default' => 0, 'min' => 0, 'max' => 6]);
    $this->add_control('empty_title', ['label' => 'No events – title', 'type' => Controls_Manager::TEXT, 'default' => 'No events found']);
    $this->add_control('empty_text', ['label' => 'No events – text', 'type' => Controls_Manager::TEXT, 'default' => 'Try another search or category.']);
    $this->add_control('show_ticketgen', ['label' => 'Ticket Generator underneath', 'type' => Controls_Manager::SWITCHER, 'default' => 'yes', 'description' => 'Switch off when the page has its own "TJ Ticket Generator" widget.']);
    $this->add_control('show_slider', ['label' => 'Flyer slider underneath', 'type' => Controls_Manager::SWITCHER, 'default' => 'yes', 'description' => 'Uses Admin Panel → Settings → Flyer slider. Hidden there if the slider is switched off.']);
    $this->add_control('show_past', ['label' => 'Expired events underneath', 'type' => Controls_Manager::SWITCHER, 'default' => 'yes', 'description' => 'Events that already ended, with who presented them and what they were about.']);
    $this->add_control('past_title', ['label' => 'Expired events title', 'type' => Controls_Manager::TEXT, 'default' => '', 'placeholder' => '⏮️ Expired Events', 'description' => 'Leave empty to use the title from Admin → Settings → Page sections.', 'condition' => ['show_past' => 'yes']]);
    $this->add_control('show_venues', ['label' => 'Venues underneath', 'type' => Controls_Manager::SWITCHER, 'default' => 'yes', 'description' => 'Venues from Admin → Venues that are set to show on the website.']);
    $this->add_control('venues_title', ['label' => 'Venues title', 'type' => Controls_Manager::TEXT, 'default' => '', 'placeholder' => '📍 Venues', 'description' => 'Leave empty to use the title from Admin → Settings → Page sections.', 'condition' => ['show_venues' => 'yes']]);
    $this->add_control('show_cities', ['label' => 'Popular cities underneath', 'type' => Controls_Manager::SWITCHER, 'default' => 'yes', 'description' => 'City tiles from Admin → Cities.']);
    $this->add_control('cities_title', ['label' => 'Popular cities title', 'type' => Controls_Manager::TEXT, 'default' => '', 'placeholder' => '🏙️ Popular Cities', 'description' => 'Leave empty to use the title from Admin → Settings → Page sections.', 'condition' => ['show_cities' => 'yes']]);
  }
  protected function tj_extra_style_controls() {
    $this->start_controls_section('tj_grid_gap', ['label' => 'Grid', 'tab' => Controls_Manager::TAB_STYLE]);
    $this->add_responsive_control('gap', ['label' => 'Space between cards', 'type' => Controls_Manager::SLIDER, 'range' => ['px' => ['min' => 0, 'max' => 60]], 'selectors' => ['{{WRAPPER}} .grid' => 'gap: {{SIZE}}px;']]);
    $this->add_group_control(Group_Control_Typography::get_type(), ['name' => 'card_title', 'label' => 'Card title', 'selector' => '{{WRAPPER}} .card-body h3']);
    $this->add_control('date_color', ['label' => 'Date color', 'type' => Controls_Manager::COLOR, 'selectors' => ['{{WRAPPER}} .card-date' => 'color: {{VALUE}};']]);
    $this->end_controls_section();
  }
  protected function tj_opts(array $s) {
    return ['showTitle' => ($s['show_title'] ?? 'yes') === 'yes', 'title' => $s['title'] ?? '', 'titleFiltered' => $s['title_filtered'] ?? '', 'category' => $s['category'] ?? '',
      'showCount' => ($s['show_count'] ?? 'yes') === 'yes', 'limit' => (int) ($s['limit'] ?? 0), 'columns' => (int) ($s['columns'] ?? 0), 'emptyTitle' => $s['empty_title'] ?? '', 'emptyText' => $s['empty_text'] ?? '', 'ticketgen' => ($s['show_ticketgen'] ?? 'yes') === 'yes', 'slider' => ($s['show_slider'] ?? 'yes') === 'yes', 'past' => ($s['show_past'] ?? 'yes') === 'yes', 'pastTitle' => (string) ($s['past_title'] ?? ''), 'venues' => ($s['show_venues'] ?? 'yes') === 'yes', 'venuesTitle' => (string) ($s['venues_title'] ?? ''), 'cities' => ($s['show_cities'] ?? 'yes') === 'yes', 'citiesTitle' => (string) ($s['cities_title'] ?? '')];
  }
}
class TJ_W_Map extends TJ_Listing_Widget { protected $tj_type = 'map';
  public function get_name() { return 'tj_map'; } public function get_title() { return 'TJ Events Map'; } public function get_icon() { return 'eicon-google-maps'; }
  protected function tj_content_controls() {
    $this->listing_controls('🗺️ Live Events on the Map', '🗺️ These events on the map');
    $this->add_control('height', ['label' => 'Map height (px, 0 = default)', 'type' => Controls_Manager::NUMBER, 'default' => 0, 'min' => 0]);
  }
  protected function tj_opts(array $s) { return ['showTitle' => ($s['show_title'] ?? 'yes') === 'yes', 'title' => $s['title'] ?? '', 'titleFiltered' => $s['title_filtered'] ?? '', 'category' => $s['category'] ?? '', 'height' => (int) ($s['height'] ?? 0)]; }
}
class TJ_W_Weather extends TJ_Widget_Base { protected $tj_type = 'weather';
  public function get_name() { return 'tj_weather'; } public function get_title() { return 'TJ Clock & Weather Bar'; } public function get_icon() { return 'eicon-clock-o'; }
  protected function tj_content_controls() {
    $this->add_control('show_weather', ['label' => 'Weather forecast', 'type' => Controls_Manager::SWITCHER, 'default' => 'yes']);
    $this->add_control('show_clock', ['label' => 'Clock & date (visitor\'s time zone)', 'type' => Controls_Manager::SWITCHER, 'default' => 'yes']);
    $this->add_control('bar_note', ['type' => Controls_Manager::RAW_HTML, 'raw' => '<small>Shows as one slim bar. Place it above the hero box.</small>']);
    $this->add_control('place_note', ['type' => Controls_Manager::RAW_HTML, 'raw' => '<small>The weather location is set in the Admin Panel → Settings → Maps & weather.</small>']);
  }
  protected function tj_extra_style_controls() {
    $this->start_controls_section('tj_glass', ['label' => 'Bar', 'tab' => Controls_Manager::TAB_STYLE]);
    $this->add_control('glass_bg', ['label' => 'Bar background', 'type' => Controls_Manager::COLOR, 'selectors' => ['{{WRAPPER}} .info-bar' => 'background: linear-gradient({{VALUE}}, {{VALUE}}) padding-box, linear-gradient(90deg, #eb742a, #376eb8) border-box;']]);
    $this->add_control('glass_text', ['label' => 'Bar text', 'type' => Controls_Manager::COLOR, 'selectors' => ['{{WRAPPER}} .info-bar, {{WRAPPER}} .info-bar .hero-clock, {{WRAPPER}} .info-bar .wx-mini' => 'color: {{VALUE}};']]);
    $this->end_controls_section();
  }
  protected function tj_opts(array $s) { return ['showWeather' => ($s['show_weather'] ?? 'yes') === 'yes', 'showClock' => ($s['show_clock'] ?? 'yes') === 'yes']; }
}
class TJ_W_Hero extends TJ_Widget_Base { protected $tj_type = 'hero';
  public function get_name() { return 'tj_hero'; } public function get_title() { return 'TJ Hero Box ("Get your ticket fix.")'; } public function get_icon() { return 'eicon-banner'; }
  protected function tj_content_controls() {
    $this->add_control('title', ['label' => 'Headline', 'type' => Controls_Manager::TEXT, 'default' => 'Get your ticket fix.']);
    $this->add_control('subtitle', ['label' => 'Text', 'type' => Controls_Manager::TEXTAREA, 'default' => 'Discover the hottest parties, concerts, comedy shows and festivals — or launch your own event and start selling tickets in minutes.']);
    $this->add_control('show_weather', ['label' => 'Weather forecast', 'type' => Controls_Manager::SWITCHER, 'default' => 'yes']);
    $this->add_control('show_clock', ['label' => 'Live clock', 'type' => Controls_Manager::SWITCHER, 'default' => 'yes']);
    $this->add_control('show_cta', ['label' => '"Become an organizer" link', 'type' => Controls_Manager::SWITCHER, 'default' => 'yes']);
    $this->add_control('carousel', ['label' => 'Background images (Admin Panel → Hero carousel)', 'type' => Controls_Manager::SWITCHER, 'default' => 'yes']);
  }
  protected function tj_extra_style_controls() {
    $this->start_controls_section('tj_hero_bg', ['label' => 'Box', 'tab' => Controls_Manager::TAB_STYLE]);
    $this->add_control('hero_bg', ['label' => 'Background (leave empty for orange & blue)', 'type' => Controls_Manager::COLOR, 'selectors' => ['{{WRAPPER}} .hero.tj-hero' => 'background: {{VALUE}};']]);
    $this->add_control('hero_text', ['label' => 'Text color', 'type' => Controls_Manager::COLOR, 'selectors' => ['{{WRAPPER}} .hero.tj-hero, {{WRAPPER}} .hero.tj-hero h1, {{WRAPPER}} .hero.tj-hero p, {{WRAPPER}} .hero-cta a.link' => 'color: {{VALUE}};']]);
    $this->end_controls_section();
  }
  protected function tj_opts(array $s) { return ['title' => $s['title'] ?? '', 'subtitle' => $s['subtitle'] ?? null, 'showWeather' => ($s['show_weather'] ?? 'yes') === 'yes', 'showClock' => ($s['show_clock'] ?? 'yes') === 'yes', 'showCta' => ($s['show_cta'] ?? 'yes') === 'yes', 'carousel' => ($s['carousel'] ?? 'yes') === 'yes']; }
}
class TJ_W_Calendar extends TJ_Widget_Base { protected $tj_type = 'calendar';
  public function get_name() { return 'tj_calendar'; } public function get_title() { return 'TJ Calendar of Events'; } public function get_icon() { return 'eicon-calendar'; }
  protected function tj_content_controls() {
    $this->add_control('title', ['label' => 'Title', 'type' => Controls_Manager::TEXT, 'default' => '', 'placeholder' => '📅 Calendar of Events', 'description' => 'Leave empty to use the title from Admin → Settings → Page sections.']);
    $this->add_control('cal_note', ['type' => Controls_Manager::RAW_HTML, 'raw' => '<small>Shows the current month. Days with events are highlighted; visitors tap a day to see its events and use ‹ › to change month.</small>']);
  }
  protected function tj_extra_style_controls() {
    $this->start_controls_section('tj_cal_c', ['label' => 'Highlighted days', 'tab' => Controls_Manager::TAB_STYLE]);
    $this->add_control('cal_hl', ['label' => 'Day number color', 'type' => Controls_Manager::COLOR, 'selectors' => ['{{WRAPPER}} .cal-cell.has-ev .cal-num' => 'background: {{VALUE}};', '{{WRAPPER}} .cal-cell.has-ev' => 'border-color: {{VALUE}};']]);
    $this->add_control('cal_ev', ['label' => 'Event label color', 'type' => Controls_Manager::COLOR, 'selectors' => ['{{WRAPPER}} .cal-ev, {{WRAPPER}} .cal-dots i' => 'background: {{VALUE}};']]);
    $this->end_controls_section();
  }
  protected function tj_opts(array $s) { return ['title' => $s['title'] ?? '']; }
}
class TJ_W_Cta extends TJ_Widget_Base { protected $tj_type = 'cta';
  public function get_name() { return 'tj_cta'; } public function get_title() { return 'TJ "Become an Organizer" Link'; } public function get_icon() { return 'eicon-call-to-action'; }
  protected function tj_content_controls() {
    $this->add_control('text', ['label' => 'Text', 'type' => Controls_Manager::TEXT, 'default' => 'Hosting an event?']);
    $this->add_control('link', ['label' => 'Link text', 'type' => Controls_Manager::TEXT, 'default' => 'Become an organizer →']);
    $this->add_control('hide_org', ['label' => 'Show "+ Create an event" to logged-in organizers', 'type' => Controls_Manager::SWITCHER, 'default' => 'yes']);
  }
  protected function tj_extra_style_controls() {
    $this->start_controls_section('tj_cta_c', ['label' => 'Link', 'tab' => Controls_Manager::TAB_STYLE]);
    $this->add_control('cta_color', ['label' => 'Text color', 'type' => Controls_Manager::COLOR, 'default' => '#FFFFFF', 'selectors' => ['{{WRAPPER}} .hero-cta, {{WRAPPER}} .hero-cta a.link' => 'color: {{VALUE}};']]);
    $this->end_controls_section();
  }
  protected function tj_opts(array $s) { return ['text' => $s['text'] ?? '', 'link' => $s['link'] ?? '', 'hideForOrganizers' => ($s['hide_org'] ?? 'yes') === 'yes']; }
}

class TJ_W_Slider extends TJ_Widget_Base { protected $tj_type = 'slider';
  public function get_name() { return 'tj_slider'; } public function get_title() { return 'TJ Flyer Slider'; } public function get_icon() { return 'eicon-slides'; }
  public function get_keywords() { return ['slider', 'slideshow', 'carousel', 'flyer', 'featured', 'event', 'ticketjunkies']; }
  protected function tj_content_controls() {
    $yes = ['type' => Controls_Manager::SWITCHER, 'default' => 'yes'];
    $this->add_control('use_site', ['label' => 'Use the settings from Admin → Settings → Flyer slider', 'type' => Controls_Manager::SWITCHER, 'default' => 'yes']);
    $own = ['use_site' => ''];
    $this->add_control('source', ['label' => 'Which flyers?', 'type' => Controls_Manager::SELECT, 'default' => 'featured', 'options' => ['featured' => 'Featured events only', 'all' => 'All upcoming events'], 'condition' => $own]);
    $this->add_control('show_title', ['label' => 'Show a title', 'type' => Controls_Manager::SWITCHER, 'default' => 'yes', 'condition' => $own]);
    $this->add_control('title', ['label' => 'Title', 'type' => Controls_Manager::TEXT, 'default' => 'Featured Events', 'condition' => $own + ['show_title' => 'yes']]);
    $this->add_control('seconds', ['label' => 'Seconds on screen per flyer', 'type' => Controls_Manager::NUMBER, 'default' => 5, 'min' => 2, 'max' => 30, 'step' => 0.5, 'condition' => $own]);
    $this->add_control('limit', ['label' => 'Most flyers to show', 'type' => Controls_Manager::NUMBER, 'default' => 12, 'min' => 1, 'max' => 30, 'condition' => $own]);
    $this->add_control('autoplay', ['label' => 'Play automatically'] + $yes + ['condition' => $own]);
    $this->add_control('play', ['label' => 'Play / pause button'] + $yes + ['condition' => $own]);
    $this->add_control('arrows', ['label' => 'Arrows'] + $yes + ['condition' => $own]);
    $this->add_control('dots', ['label' => 'Dots'] + $yes + ['condition' => $own]);
    $this->add_control('info', ['label' => 'Event name, date & Get tickets on each flyer'] + $yes + ['condition' => $own]);
    $this->add_control('slider_note', ['type' => Controls_Manager::RAW_HTML, 'raw' => '<small>Only upcoming, published events with a flyer are shown. Feature events in the Admin Panel → Events (☆ Feature).</small>']);
  }
  protected function tj_opts(array $s) {
    if (($s['use_site'] ?? 'yes') === 'yes') return [];
    $b = function ($k) use ($s) { return ($s[$k] ?? 'yes') === 'yes'; };
    return ['source' => $s['source'] ?? 'featured', 'title' => $b('show_title') ? (string) ($s['title'] ?? '') : false, 'seconds' => (float) ($s['seconds'] ?? 5), 'limit' => (int) ($s['limit'] ?? 12),
      'autoplay' => $b('autoplay'), 'play' => $b('play'), 'arrows' => $b('arrows'), 'dots' => $b('dots'), 'info' => $b('info')];
  }
}

class TJ_W_Town extends TJ_Widget_Base { protected $tj_type = 'town';
  public function get_name() { return 'tj_town'; } public function get_title() { return "TJ What's Happening in Your Town"; } public function get_icon() { return 'eicon-map-pin'; }
  protected function tj_content_controls() {
    $this->add_control('town_note', ['type' => Controls_Manager::RAW_HTML, 'raw' => '<small>Flyers of upcoming events, each with an optional description and a Find out more button. The title, layout, descriptions and links are set in <b>Admin Panel → Your Town</b>.</small>']);
  }
  protected function tj_opts(array $s) { return []; }
}
class TJ_W_Sponsors extends TJ_Widget_Base { protected $tj_type = 'sponsors';
  public function get_name() { return 'tj_sponsors'; } public function get_title() { return 'TJ Sponsors'; } public function get_icon() { return 'eicon-logo'; }
  protected function tj_content_controls() {
    $this->add_control('title', ['label' => 'Title', 'type' => Controls_Manager::TEXT, 'default' => '', 'placeholder' => '🤝 Our Sponsors', 'description' => 'Leave empty to use the title from Admin → Settings → Page sections.']);
    $this->add_control('sponsors_note', ['type' => Controls_Manager::RAW_HTML, 'raw' => '<small>Sponsor logos, 4 or more at a time, fading out and in as a group. The sponsors, timing and effects are set in <b>Admin → Settings → Sponsors</b>.</small>']);
  }
  protected function tj_opts(array $s) { return ['title' => (string) ($s['title'] ?? '')]; }
}
class TJ_W_Past extends TJ_Widget_Base { protected $tj_type = 'past';
  public function get_name() { return 'tj_past'; } public function get_title() { return 'TJ Expired Events'; } public function get_icon() { return 'eicon-history'; }
  protected function tj_content_controls() {
    $this->add_control('title', ['label' => 'Title', 'type' => Controls_Manager::TEXT, 'default' => '', 'placeholder' => '⏮️ Expired Events', 'description' => 'Leave empty to use the title from Admin → Settings → Page sections.']);
    $this->add_control('past_note', ['type' => Controls_Manager::RAW_HTML, 'raw' => '<small>Events that already ended, 6 at a time with a "Show more" button. Hidden when there are none.</small>']);
  }
  protected function tj_opts(array $s) { return ['title' => (string) ($s['title'] ?? '')]; }
}
class TJ_W_Venues extends TJ_Widget_Base { protected $tj_type = 'venues';
  public function get_name() { return 'tj_venues'; } public function get_title() { return 'TJ Venues'; } public function get_icon() { return 'eicon-map-pin'; }
  protected function tj_content_controls() {
    $this->add_control('title', ['label' => 'Title', 'type' => Controls_Manager::TEXT, 'default' => '', 'placeholder' => '📍 Venues', 'description' => 'Leave empty to use the title from Admin → Settings → Page sections.']);
    $this->add_control('venues_note', ['type' => Controls_Manager::RAW_HTML, 'raw' => '<small>Venue cards (photo, name, address) from <b>Admin → Venues</b>, 8 at a time with a "Show more" button. Each opens its own venue page with contact details, social links and its events.</small>']);
  }
  protected function tj_opts(array $s) { return ['title' => (string) ($s['title'] ?? '')]; }
}
class TJ_W_Cities extends TJ_Widget_Base { protected $tj_type = 'cities';
  public function get_name() { return 'tj_cities'; } public function get_title() { return 'TJ Popular Cities'; } public function get_icon() { return 'eicon-gallery-grid'; }
  protected function tj_content_controls() {
    $this->add_control('title', ['label' => 'Title', 'type' => Controls_Manager::TEXT, 'default' => '', 'placeholder' => '🏙️ Popular Cities', 'description' => 'Leave empty to use the title from Admin → Settings → Page sections.']);
    $this->add_control('cities_note', ['type' => Controls_Manager::RAW_HTML, 'raw' => '<small>Small city photo tiles from <b>Admin → Cities</b>, 6 at a time with a "Load more cities" button. Each opens a city page with its upcoming events.</small>']);
  }
  protected function tj_opts(array $s) { return ['title' => (string) ($s['title'] ?? '')]; }
}
class TJ_W_Promo extends TJ_Widget_Base { protected $tj_type = 'promo';
  public function get_name() { return 'tj_promo'; } public function get_title() { return 'TJ "Sell Tickets Here" Band'; } public function get_icon() { return 'eicon-call-to-action'; }
  protected function tj_content_controls() {
    $this->add_control('title', ['label' => 'Title', 'type' => Controls_Manager::TEXT, 'default' => '', 'placeholder' => 'Throw events? Sell tickets here.', 'description' => 'Empty = the wording from Admin → Settings → Page sections.']);
    $this->add_control('text', ['label' => 'Text', 'type' => Controls_Manager::TEXTAREA, 'default' => '', 'placeholder' => 'Create your event page, set ticket types and prices, track sales and check guests in at the door.']);
    $this->add_control('button', ['label' => 'Button text', 'type' => Controls_Manager::TEXT, 'default' => '', 'placeholder' => "Start selling — it's free"]);
    $this->add_control('hide_org', ['label' => 'Hide from logged-in organizers', 'type' => Controls_Manager::SWITCHER, 'default' => 'yes']);
  }
  protected function tj_opts(array $s) { return ['title' => (string) ($s['title'] ?? ''), 'text' => (string) ($s['text'] ?? ''), 'button' => (string) ($s['button'] ?? ''), 'hideForOrganizers' => ($s['hide_org'] ?? 'yes') === 'yes']; }
}

/** The complete TicketJunkies header bar (logo, menu, cart, day/night switch, ☰) for an Elementor header template. */
class TJ_W_SiteHeader extends TJ_Widget_Base { protected $tj_type = 'header';
  public function get_name() { return 'tj_site_header'; } public function get_title() { return 'TJ Site Header (logo, menu, cart, day/night)'; } public function get_icon() { return 'eicon-header'; }
  public function get_keywords() { return ['header', 'menu', 'nav', 'logo', 'cart', 'ticketjunkies']; }
  protected function register_controls() {
    $this->start_controls_section('tj_content', ['label' => 'Header', 'tab' => Controls_Manager::TAB_CONTENT]);
    $this->add_control('note', ['type' => Controls_Manager::RAW_HTML, 'raw' => '<small>The links are the menu <b>"TicketJunkies header"</b>: edit them in <b>Appearance → Menus</b> or <b>Customize → Menus</b> (each link has <i>Show to</i> and <i>Look</i>). Use one TJ Site Header per page. Phones and tablets get the ☰ menu.</small>']);
    $this->add_control('use_site', ['label' => 'Use the settings from Customize → Header', 'type' => Controls_Manager::SWITCHER, 'default' => 'yes', 'description' => 'Switch off to choose the logo, layout and buttons here.']);
    $own = ['use_site!' => 'yes'];
    $this->add_control('logo', ['label' => 'Logo (empty = the site logo)', 'type' => Controls_Manager::MEDIA, 'default' => ['url' => ''], 'condition' => $own]);
    $this->add_control('layout', ['label' => 'Layout (computers)', 'type' => Controls_Manager::SELECT, 'default' => 'right', 'options' => ['right' => 'Logo left, menu on the right', 'center' => 'Logo left, menu in the middle', 'stacked' => 'Logo on top, menu underneath'], 'condition' => $own]);
    $this->add_control('cart', ['label' => 'Cart button', 'type' => Controls_Manager::SWITCHER, 'default' => 'yes', 'condition' => $own]);
    $this->add_control('switch', ['label' => 'Day / night switch', 'type' => Controls_Manager::SWITCHER, 'default' => 'yes', 'condition' => $own]);
    $this->add_control('who', ['label' => 'Name & role of the person logged in', 'type' => Controls_Manager::SWITCHER, 'default' => 'yes', 'condition' => $own]);
    $this->end_controls_section();
    $this->start_controls_section('tj_bar', ['label' => 'Header bar', 'tab' => Controls_Manager::TAB_STYLE]);
    $T = '{{WRAPPER}} .tj-site-header';
    $this->add_control('bar_bg', ['label' => 'Background (day mode)', 'type' => Controls_Manager::COLOR, 'selectors' => ['html:not([data-theme="dark"]) ' . $T . ' .topbar' => 'background: {{VALUE}} !important;']]);
    $this->add_control('bar_bg_dark', ['label' => 'Background (night mode)', 'type' => Controls_Manager::COLOR, 'selectors' => ['html[data-theme="dark"] ' . $T . ' .topbar' => 'background: {{VALUE}} !important;']]);
    $this->add_control('bar_line', ['label' => 'Line under the header', 'type' => Controls_Manager::COLOR, 'selectors' => [$T . ' .topbar' => 'border-bottom-color: {{VALUE}} !important;']]);
    $this->add_responsive_control('bar_h', ['label' => 'Height', 'type' => Controls_Manager::SLIDER, 'size_units' => ['px'], 'range' => ['px' => ['min' => 44, 'max' => 160]], 'selectors' => [$T . ' .topbar-inner' => 'height: {{SIZE}}px !important; min-height: {{SIZE}}px;']]);
    $this->add_responsive_control('logo_h', ['label' => 'Logo height', 'type' => Controls_Manager::SLIDER, 'size_units' => ['px'], 'range' => ['px' => ['min' => 16, 'max' => 140]], 'selectors' => [$T . ' .brand img' => 'height: {{SIZE}}px !important;']]);
    $this->end_controls_section();
    $this->start_controls_section('tj_links', ['label' => 'Menu links', 'tab' => Controls_Manager::TAB_STYLE]);
    $L = $T . ' .nav a:not(.btn), ' . $T . ' .nav button.link, ' . $T . ' .cart-btn, ' . $T . ' .menu-btn, ' . $T . ' .nav-dd-btn';
    $this->add_group_control(Group_Control_Typography::get_type(), ['name' => 'link_type', 'label' => 'Link text', 'selector' => $T . ' .nav a, ' . $T . ' .nav button.link']);
    $this->add_control('link_c', ['label' => 'Link colour (day mode)', 'type' => Controls_Manager::COLOR, 'selectors' => ['html:not([data-theme="dark"]) ' . str_replace(', ', ', html:not([data-theme="dark"]) ', $L) => 'color: {{VALUE}} !important;']]);
    $this->add_control('link_c_dark', ['label' => 'Link colour (night mode)', 'type' => Controls_Manager::COLOR, 'selectors' => ['html[data-theme="dark"] ' . str_replace(', ', ', html[data-theme="dark"] ', $L) => 'color: {{VALUE}} !important;']]);
    $this->add_control('link_hover', ['label' => 'Pointed at / current page', 'type' => Controls_Manager::COLOR, 'selectors' => [$T . ' .nav a:not(.btn):hover, ' . $T . ' .nav a.active:not(.btn)' => 'color: {{VALUE}} !important;']]);
    $this->add_responsive_control('link_gap', ['label' => 'Space between links', 'type' => Controls_Manager::SLIDER, 'size_units' => ['px'], 'range' => ['px' => ['min' => 0, 'max' => 40]], 'selectors' => [$T . ' .nav' => 'gap: {{SIZE}}px;']]);
    $this->end_controls_section();
    $this->start_controls_section('tj_btns', ['label' => 'Button links', 'tab' => Controls_Manager::TAB_STYLE]);
    $this->add_control('b_orange', ['label' => 'Orange buttons (Sign Up, + Create Event)', 'type' => Controls_Manager::COLOR, 'selectors' => [$T . ' .nav a.btn-primary' => 'background: {{VALUE}} !important;']]);
    $this->add_control('b_green', ['label' => 'Green boxes (My Events)', 'type' => Controls_Manager::COLOR, 'selectors' => [$T . ' .nav a.events-link' => 'background: {{VALUE}} !important;']]);
    $this->add_control('b_blue', ['label' => 'Blue boxes (Admin Panel)', 'type' => Controls_Manager::COLOR, 'selectors' => [$T . ' .nav a.admin-link' => 'background: {{VALUE}} !important;']]);
    $this->add_responsive_control('b_radius', ['label' => 'Button corners', 'type' => Controls_Manager::SLIDER, 'size_units' => ['px'], 'range' => ['px' => ['min' => 0, 'max' => 30]], 'selectors' => [$T . ' .nav a.btn' => 'border-radius: {{SIZE}}px !important;']]);
    $this->end_controls_section();
  }
  protected function render() {
    $s = $this->get_settings_for_display();
    $o = null;
    if (($s['use_site'] ?? 'yes') !== 'yes') {
      $o = ['logo' => (string) ($s['logo']['url'] ?? ''), 'layout' => (string) ($s['layout'] ?? 'right'), 'cart' => ($s['cart'] ?? 'yes') === 'yes', 'switch' => ($s['switch'] ?? 'yes') === 'yes', 'who' => ($s['who'] ?? 'yes') === 'yes'];
    }
    echo TJ_Frontend::header_html($o); // phpcs:ignore -- built and escaped in header_html()
  }
}

/** Ticket Generator: "order printed tickets" section, every word, point, picture and colour editable. */
class TJ_W_TicketGen extends TJ_Widget_Base { protected $tj_type = 'ticketgen';
  public function get_name() { return 'tj_ticketgen'; } public function get_title() { return 'TJ Ticket Generator (printed tickets)'; } public function get_icon() { return 'eicon-print'; }
  public function get_keywords() { return ['ticket', 'print', 'printed', 'generator', 'qr', 'ticketjunkies']; }
  protected function tj_content_controls() {
    $this->add_control('show_kicker', ['label' => 'Small label above the title', 'type' => Controls_Manager::SWITCHER, 'default' => 'yes']);
    $this->add_control('kicker', ['label' => 'Label text', 'type' => Controls_Manager::TEXT, 'default' => 'Real tickets · Your design · Zero fakes', 'condition' => ['show_kicker' => 'yes']]);
    $this->add_control('title', ['label' => 'Title', 'type' => Controls_Manager::TEXT, 'default' => '🎟️ Ticket Generator', 'label_block' => true]);
    $this->add_control('text', ['label' => 'Text', 'type' => Controls_Manager::TEXTAREA, 'rows' => 4, 'default' => 'Promoter, party-goer or just visiting? Order real, physical tickets, printed and designed your way. Every ticket gets its own unique QR code and is security protected, so copies get caught at the door. Scan them in seconds with the TicketJunkies Ticket Scanner.']);
    $rep = new \Elementor\Repeater();
    $rep->add_control('i', ['label' => 'Icon (an emoji)', 'type' => Controls_Manager::TEXT, 'default' => '✅']);
    $rep->add_control('t', ['label' => 'Title', 'type' => Controls_Manager::TEXT, 'default' => 'A point']);
    $rep->add_control('d', ['label' => 'Text', 'type' => Controls_Manager::TEXTAREA, 'rows' => 2, 'default' => '']);
    $this->add_control('points', ['label' => 'Points', 'type' => Controls_Manager::REPEATER, 'fields' => $rep->get_controls(), 'title_field' => '{{{ i }}} {{{ t }}}', 'prevent_empty' => false, 'default' => [
      ['i' => '🎨', 't' => 'Designed your way', 'd' => 'Your flyer, colours and logo, or build it from scratch with the drag-and-drop Designer.'],
      ['i' => '🔳', 't' => 'A unique QR code on every ticket', 'd' => 'No two tickets are the same, so every one can be checked.'],
      ['i' => '🛡️', 't' => 'Security protected', 'd' => 'Each code scans once. Copies and fakes get caught at the door.'],
      ['i' => '📱', 't' => 'Scan with the TicketJunkies scanner', 'd' => 'Check guests in from any phone with the free Ticket Scanner.'],
    ]]);
    $this->add_control('button', ['label' => 'Button text', 'type' => Controls_Manager::TEXT, 'default' => '🖨️ Order printed tickets', 'separator' => 'before']);
    $this->add_control('link', ['label' => 'Button link', 'type' => Controls_Manager::URL, 'placeholder' => 'Empty = the printed tickets page', 'default' => ['url' => '']]);
    $this->add_control('show_note', ['label' => 'Note next to the button', 'type' => Controls_Manager::SWITCHER, 'default' => 'yes']);
    $this->add_control('note', ['label' => 'Note text', 'type' => Controls_Manager::TEXTAREA, 'rows' => 2, 'default' => "Free to set up. You'll add your event first, then design and order your tickets.", 'condition' => ['show_note' => 'yes']]);
    $this->add_control('show_art', ['label' => 'Ticket pictures', 'type' => Controls_Manager::SWITCHER, 'default' => 'yes', 'separator' => 'before']);
    $this->add_control('img1', ['label' => 'Picture 1 (back)', 'type' => Controls_Manager::MEDIA, 'default' => ['url' => TJ_URL . 'assets/img/ticketgen/ticket-1.jpg'], 'condition' => ['show_art' => 'yes']]);
    $this->add_control('img2', ['label' => 'Picture 2 (front)', 'type' => Controls_Manager::MEDIA, 'default' => ['url' => TJ_URL . 'assets/img/ticketgen/ticket-2.jpg'], 'condition' => ['show_art' => 'yes']]);
    $this->add_control('show_badge', ['label' => 'Badge on the pictures', 'type' => Controls_Manager::SWITCHER, 'default' => 'yes', 'condition' => ['show_art' => 'yes']]);
    $this->add_control('badge', ['label' => 'Badge text', 'type' => Controls_Manager::TEXT, 'default' => '🔳 Unique QR on every ticket', 'condition' => ['show_art' => 'yes', 'show_badge' => 'yes']]);
  }
  protected function tj_extra_style_controls() {
    $T = '{{WRAPPER}} .tg';
    $this->start_controls_section('tg_box', ['label' => 'Section box', 'tab' => Controls_Manager::TAB_STYLE]);
    $this->add_group_control(\Elementor\Group_Control_Background::get_type(), ['name' => 'tg_bg', 'types' => ['classic', 'gradient'], 'selector' => $T]);
    $this->add_responsive_control('tg_radius', ['label' => 'Corners', 'type' => Controls_Manager::SLIDER, 'size_units' => ['px'], 'range' => ['px' => ['min' => 0, 'max' => 60]], 'selectors' => [$T => 'border-radius: {{SIZE}}px;']]);
    $this->add_responsive_control('tg_pad', ['label' => 'Inner space', 'type' => Controls_Manager::DIMENSIONS, 'size_units' => ['px', '%', 'em'], 'selectors' => [$T => 'padding: {{TOP}}{{UNIT}} {{RIGHT}}{{UNIT}} {{BOTTOM}}{{UNIT}} {{LEFT}}{{UNIT}};']]);
    $this->end_controls_section();
    $this->start_controls_section('tg_words', ['label' => 'Words', 'tab' => Controls_Manager::TAB_STYLE]);
    $this->add_control('tg_kicker_c', ['label' => 'Label colour', 'type' => Controls_Manager::COLOR, 'selectors' => [$T . ' .tg-kicker' => 'color: {{VALUE}}; border-color: {{VALUE}};']]);
    $this->add_group_control(Group_Control_Typography::get_type(), ['name' => 'tg_title_t', 'label' => 'Title', 'selector' => $T . ' h2']);
    $this->add_control('tg_title_c', ['label' => 'Title colour', 'type' => Controls_Manager::COLOR, 'selectors' => [$T . ' h2' => 'color: {{VALUE}};']]);
    $this->add_group_control(Group_Control_Typography::get_type(), ['name' => 'tg_text_t', 'label' => 'Text', 'selector' => $T . ' .tg-lead']);
    $this->add_control('tg_text_c', ['label' => 'Text colour', 'type' => Controls_Manager::COLOR, 'selectors' => [$T . ' .tg-lead' => 'color: {{VALUE}};']]);
    $this->add_control('tg_pt_c', ['label' => 'Point titles colour', 'type' => Controls_Manager::COLOR, 'selectors' => [$T . ' .tg-pts strong' => 'color: {{VALUE}};']]);
    $this->add_control('tg_pd_c', ['label' => 'Point text colour', 'type' => Controls_Manager::COLOR, 'selectors' => [$T . ' .tg-pts span:not(.tg-ico)' => 'color: {{VALUE}};']]);
    $this->add_control('tg_note_c', ['label' => 'Note colour', 'type' => Controls_Manager::COLOR, 'selectors' => [$T . ' .tg-note' => 'color: {{VALUE}};']]);
    $this->end_controls_section();
    $this->start_controls_section('tg_btn_s', ['label' => 'Button & badge', 'tab' => Controls_Manager::TAB_STYLE]);
    $this->add_group_control(Group_Control_Typography::get_type(), ['name' => 'tg_btn_t', 'label' => 'Button text', 'selector' => $T . ' .tg-btn']);
    $this->add_control('tg_btn_bg', ['label' => 'Button colour', 'type' => Controls_Manager::COLOR, 'selectors' => [$T . ' .tg-btn' => 'background: {{VALUE}} !important;']]);
    $this->add_control('tg_btn_c', ['label' => 'Button text colour', 'type' => Controls_Manager::COLOR, 'selectors' => [$T . ' .tg-btn' => 'color: {{VALUE}} !important;']]);
    $this->add_control('tg_badge_bg', ['label' => 'Badge colour', 'type' => Controls_Manager::COLOR, 'selectors' => [$T . ' .tg-badge' => 'background: {{VALUE}};']]);
    $this->end_controls_section();
  }
  protected function tj_opts(array $s) {
    $y = function ($k) use ($s) { return ($s[$k] ?? 'yes') === 'yes'; };
    $pts = [];
    foreach ((array) ($s['points'] ?? []) as $r) if (is_array($r)) $pts[] = ['i' => (string) ($r['i'] ?? ''), 't' => (string) ($r['t'] ?? ''), 'd' => (string) ($r['d'] ?? '')];
    return ['kicker' => (string) ($s['kicker'] ?? ''), 'showKicker' => $y('show_kicker'), 'title' => (string) ($s['title'] ?? ''), 'text' => (string) ($s['text'] ?? ''), 'points' => $pts, 'noPoints' => !$pts,
      'button' => (string) ($s['button'] ?? ''), 'link' => (string) ($s['link']['url'] ?? ''), 'note' => (string) ($s['note'] ?? ''), 'showNote' => $y('show_note'),
      'showArt' => $y('show_art'), 'img1' => (string) ($s['img1']['url'] ?? ''), 'img2' => (string) ($s['img2']['url'] ?? ''), 'badge' => (string) ($s['badge'] ?? ''), 'showBadge' => $y('show_badge')];
  }
}

/** v2.0.101: "Sell seated events" section (seat maps, tables, booths, skyboxes), every word, point and the picture editable. */
class TJ_W_Seating extends TJ_Widget_Base { protected $tj_type = 'seating';
  public function get_name() { return 'tj_seating'; } public function get_title() { return 'TJ Seated Events (seat maps)'; } public function get_icon() { return 'eicon-gallery-grid'; }
  public function get_keywords() { return ['seat', 'seating', 'seat map', 'table', 'booth', 'skybox', 'vip', 'ticketjunkies']; }
  protected function tj_content_controls() {
    $this->add_control('show_kicker', ['label' => 'Small label above the title', 'type' => Controls_Manager::SWITCHER, 'default' => 'yes']);
    $this->add_control('kicker', ['label' => 'Label text', 'type' => Controls_Manager::TEXT, 'default' => 'Rows · Tables · Booths · Skyboxes', 'condition' => ['show_kicker' => 'yes']]);
    $this->add_control('title', ['label' => 'Title', 'type' => Controls_Manager::TEXT, 'default' => '💺 Sell Seated Events', 'label_block' => true]);
    $this->add_control('text', ['label' => 'Text', 'type' => Controls_Manager::TEXTAREA, 'rows' => 4, 'default' => 'Theatres, galas, comedy clubs, arenas and lounges: let every guest pick their exact seat. Build your seat map in minutes. Draw it yourself, or upload your venue\'s floor plan and fill it with seats.']);
    $rep = new \Elementor\Repeater();
    $rep->add_control('i', ['label' => 'Icon (an emoji)', 'type' => Controls_Manager::TEXT, 'default' => '✅']);
    $rep->add_control('t', ['label' => 'Title', 'type' => Controls_Manager::TEXT, 'default' => 'A point']);
    $rep->add_control('d', ['label' => 'Text', 'type' => Controls_Manager::TEXTAREA, 'rows' => 2, 'default' => '']);
    $pts = []; foreach (TJ_ElNative::SEAT_POINTS as $p) $pts[] = ['i' => $p[0], 't' => $p[1], 'd' => $p[2]];
    $this->add_control('points', ['label' => 'Points', 'type' => Controls_Manager::REPEATER, 'fields' => $rep->get_controls(), 'title_field' => '{{{ i }}} {{{ t }}}', 'prevent_empty' => false, 'default' => $pts]);
    $this->add_control('button', ['label' => 'Button text', 'type' => Controls_Manager::TEXT, 'default' => '💺 Create a seated event', 'separator' => 'before']);
    $this->add_control('link', ['label' => 'Button link', 'type' => Controls_Manager::URL, 'placeholder' => 'Empty = Create Event (sign-up page for visitors)', 'default' => ['url' => '']]);
    $this->add_control('show_note', ['label' => 'Note next to the button', 'type' => Controls_Manager::SWITCHER, 'default' => 'yes']);
    $this->add_control('note', ['label' => 'Note text', 'type' => Controls_Manager::TEXTAREA, 'rows' => 2, 'default' => 'Free to set up. Choose Assigned seating in step 3 of Create Event.', 'condition' => ['show_note' => 'yes']]);
    $this->add_control('show_art', ['label' => 'Seat map picture', 'type' => Controls_Manager::SWITCHER, 'default' => 'yes', 'separator' => 'before']);
    $this->add_control('img', ['label' => 'Picture', 'type' => Controls_Manager::MEDIA, 'default' => ['url' => TJ_URL . 'assets/img/seating/seat-map.jpg'], 'condition' => ['show_art' => 'yes']]);
    $this->add_control('show_badge', ['label' => 'Badge on the picture', 'type' => Controls_Manager::SWITCHER, 'default' => 'yes', 'condition' => ['show_art' => 'yes']]);
    $this->add_control('badge', ['label' => 'Badge text', 'type' => Controls_Manager::TEXT, 'default' => '💺 Guests pick their exact seat', 'condition' => ['show_art' => 'yes', 'show_badge' => 'yes']]);
  }
  protected function tj_opts(array $s) {
    $y = function ($k) use ($s) { return ($s[$k] ?? 'yes') === 'yes'; };
    $pts = [];
    foreach ((array) ($s['points'] ?? []) as $r) if (is_array($r)) $pts[] = ['i' => (string) ($r['i'] ?? ''), 't' => (string) ($r['t'] ?? ''), 'd' => (string) ($r['d'] ?? '')];
    return ['kicker' => (string) ($s['kicker'] ?? ''), 'showKicker' => $y('show_kicker'), 'title' => (string) ($s['title'] ?? ''), 'text' => (string) ($s['text'] ?? ''), 'points' => $pts, 'noPoints' => !$pts,
      'button' => (string) ($s['button'] ?? ''), 'link' => (string) ($s['link']['url'] ?? ''), 'note' => (string) ($s['note'] ?? ''), 'showNote' => $y('show_note'),
      'showArt' => $y('show_art'), 'img' => (string) ($s['img']['url'] ?? ''), 'badge' => (string) ($s['badge'] ?? ''), 'showBadge' => $y('show_badge')];
  }
}

/** v2.0.89: Contact form as an Elementor widget (replaces the [tj_contact] shortcode on the Contact Us page). */
class TJ_W_ContactForm extends \Elementor\Widget_Base {
  public function get_name() { return 'tj_contact_form'; }
  public function get_title() { return 'TJ Contact Form'; }
  public function get_icon() { return 'eicon-form-horizontal'; }
  public function get_categories() { return ['ticketjunkies']; }
  public function get_keywords() { return ['contact', 'form', 'message', 'ticketjunkies']; }
  protected function is_dynamic_content(): bool { return true; }
  protected function register_controls() {
    $this->start_controls_section('c', ['label' => 'Contact form', 'tab' => Controls_Manager::TAB_CONTENT]);
    $this->add_control('note', ['type' => Controls_Manager::RAW_HTML, 'raw' => '<small>The form fields, topics, button text and who gets the messages are set in <b>TicketJunkies → Forms → Contact us</b>. Messages are saved under <b>TicketJunkies → Contact messages</b> and emailed to you.</small>']);
    $this->add_control('footnote', ['label' => 'Small print under the button', 'type' => Controls_Manager::TEXTAREA, 'rows' => 2, 'default' => '', 'placeholder' => 'We usually reply within one business day. By sending this message you agree to our Privacy Policy.', 'description' => 'Empty = the standard text with a link to your Privacy Policy.']);
    $this->end_controls_section();
    $this->start_controls_section('s', ['label' => 'Form box', 'tab' => Controls_Manager::TAB_STYLE]);
    $this->add_control('box_bg', ['label' => 'Background', 'type' => Controls_Manager::COLOR, 'selectors' => ['{{WRAPPER}} .tj-contact' => 'background: {{VALUE}};']]);
    $this->add_control('box_line', ['label' => 'Border colour', 'type' => Controls_Manager::COLOR, 'selectors' => ['{{WRAPPER}} .tj-contact' => 'border-color: {{VALUE}};']]);
    $this->add_responsive_control('box_radius', ['label' => 'Corners', 'type' => Controls_Manager::SLIDER, 'range' => ['px' => ['min' => 0, 'max' => 40]], 'selectors' => ['{{WRAPPER}} .tj-contact' => 'border-radius: {{SIZE}}{{UNIT}};']]);
    $this->add_responsive_control('box_pad', ['label' => 'Padding', 'type' => Controls_Manager::DIMENSIONS, 'size_units' => ['px', 'em'], 'selectors' => ['{{WRAPPER}} .tj-contact' => 'padding: {{TOP}}{{UNIT}} {{RIGHT}}{{UNIT}} {{BOTTOM}}{{UNIT}} {{LEFT}}{{UNIT}};']]);
    $this->add_control('label_color', ['label' => 'Label colour', 'type' => Controls_Manager::COLOR, 'selectors' => ['{{WRAPPER}} .tj-contact label' => 'color: {{VALUE}};']]);
    $this->add_group_control(Group_Control_Typography::get_type(), ['name' => 'label_type', 'label' => 'Labels', 'selector' => '{{WRAPPER}} .tj-contact label']);
    $this->add_control('btn_bg', ['label' => 'Button colour', 'type' => Controls_Manager::COLOR, 'separator' => 'before', 'selectors' => ['{{WRAPPER}} .tj-contact .tj-info-btn' => 'background: {{VALUE}};']]);
    $this->add_control('btn_color', ['label' => 'Button text colour', 'type' => Controls_Manager::COLOR, 'selectors' => ['{{WRAPPER}} .tj-contact .tj-info-btn' => 'color: {{VALUE}} !important;']]);
    $this->add_group_control(Group_Control_Typography::get_type(), ['name' => 'btn_type', 'label' => 'Button text', 'selector' => '{{WRAPPER}} .tj-contact .tj-info-btn']);
    $this->end_controls_section();
  }
  protected function render() {
    if (!class_exists('TJ_Pages')) return;
    $html = TJ_Pages::shortcode([]);
    $note = trim((string) ($this->get_settings_for_display('footnote') ?? ''));
    if ($note !== '') $html = preg_replace('~<p class="tj-contact-note">.*?</p>~s', '<p class="tj-contact-note">' . wp_kses_post($note) . '</p>', $html, 1);
    echo '<div class="tj-info-page" style="max-width:none;padding:0;margin:0">' . $html . '</div>'; // phpcs:ignore
  }
}
/** v2.0.89: Blog posts as an Elementor widget (replaces the [tj_blog] shortcode on the Blogs page). */
class TJ_W_Blog extends \Elementor\Widget_Base {
  public function get_name() { return 'tj_blog'; }
  public function get_title() { return 'TJ Blog Posts'; }
  public function get_icon() { return 'eicon-posts-grid'; }
  public function get_categories() { return ['ticketjunkies']; }
  public function get_keywords() { return ['blog', 'posts', 'news', 'ticketjunkies']; }
  protected function is_dynamic_content(): bool { return true; }
  protected function register_controls() {
    $this->start_controls_section('c', ['label' => 'Blog posts', 'tab' => Controls_Manager::TAB_CONTENT]);
    $this->add_control('per_page', ['label' => 'Posts per page', 'type' => Controls_Manager::NUMBER, 'default' => 9, 'min' => 1, 'max' => 30]);
    $this->add_control('show_topics', ['label' => 'Topic buttons', 'type' => Controls_Manager::SWITCHER, 'default' => 'yes']);
    $this->add_control('show_big', ['label' => 'Newest post shown large', 'type' => Controls_Manager::SWITCHER, 'default' => 'yes']);
    $this->add_control('show_hero', ['label' => 'Built-in blog banner', 'type' => Controls_Manager::SWITCHER, 'default' => '', 'description' => 'Off when the page has its own banner made of Elementor widgets.']);
    $this->add_control('note', ['type' => Controls_Manager::RAW_HTML, 'raw' => '<small>Posts come from <b>Posts → All Posts</b>; topics are the post categories.</small>']);
    $this->end_controls_section();
    $this->start_controls_section('s', ['label' => 'Cards', 'tab' => Controls_Manager::TAB_STYLE]);
    $this->add_control('card_bg', ['label' => 'Card background', 'type' => Controls_Manager::COLOR, 'selectors' => ['{{WRAPPER}} .tj-blog-card' => 'background: {{VALUE}};']]);
    $this->add_control('title_color', ['label' => 'Title colour', 'type' => Controls_Manager::COLOR, 'selectors' => ['{{WRAPPER}} .tj-blog-card h3' => 'color: {{VALUE}};']]);
    $this->add_group_control(Group_Control_Typography::get_type(), ['name' => 'title_type', 'label' => 'Titles', 'selector' => '{{WRAPPER}} .tj-blog-card h3']);
    $this->add_control('cat_color', ['label' => 'Topic label colour', 'type' => Controls_Manager::COLOR, 'selectors' => ['{{WRAPPER}} .tj-blog-cat' => 'color: {{VALUE}};']]);
    $this->add_responsive_control('card_radius', ['label' => 'Card corners', 'type' => Controls_Manager::SLIDER, 'range' => ['px' => ['min' => 0, 'max' => 40]], 'selectors' => ['{{WRAPPER}} .tj-blog-card' => 'border-radius: {{SIZE}}{{UNIT}};']]);
    $this->add_responsive_control('gap', ['label' => 'Space between cards', 'type' => Controls_Manager::SLIDER, 'range' => ['px' => ['min' => 0, 'max' => 60]], 'selectors' => ['{{WRAPPER}} .tj-blog-grid' => 'gap: {{SIZE}}{{UNIT}};']]);
    $this->end_controls_section();
  }
  protected function render() {
    if (!class_exists('TJ_Blog')) return;
    $s = $this->get_settings_for_display();
    echo '<div class="tj-info-page" style="max-width:none;padding:0;margin:0">' . TJ_Blog::shortcode(['hero' => ($s['show_hero'] ?? '') === 'yes', 'per_page' => (int) ($s['per_page'] ?? 9), 'topics' => ($s['show_topics'] ?? 'yes') === 'yes', 'big' => ($s['show_big'] ?? 'yes') === 'yes']) . '</div>'; // phpcs:ignore
  }
}

function tj_elementor_widget_classes() {
  return ['TJ_W_SiteHeader', 'TJ_W_TicketGen', 'TJ_W_Seating', 'TJ_W_Slider', 'TJ_W_Hero', 'TJ_W_Search', 'TJ_W_Weather', 'TJ_W_Cta', 'TJ_W_Chips', 'TJ_W_Map', 'TJ_W_Calendar', 'TJ_W_Sponsors', 'TJ_W_Town', 'TJ_W_Grid', 'TJ_W_Past', 'TJ_W_Venues', 'TJ_W_Cities', 'TJ_W_Promo', 'TJ_W_Event', 'TJ_W_Checkout', 'TJ_W_Tickets', 'TJ_W_Organizer', 'TJ_W_Admin', 'TJ_W_Login', 'TJ_W_Register', 'TJ_W_Ticket', 'TJ_W_Scanner', 'TJ_W_Home', 'TJ_W_ContactForm', 'TJ_W_Blog'];
}
