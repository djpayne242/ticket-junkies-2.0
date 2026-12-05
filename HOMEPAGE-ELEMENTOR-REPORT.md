# Ticket Junkies home page: Elementor widgets report (v2.0.90)

## 1. Audit: where the home page parts really come from

The live home page (page 12) is one container holding a Spacer and one **Text Editor**. That Text Editor contains the five shortcodes `[ticketjunkies widget="search"]`, `weather`, `chips`, `map` and `grid`.

None of them are in the theme. They all come from the **TicketJunkies plugin**:

| Part | Shortcode registered in | Drawn by (browser code) | Data source |
|---|---|---|---|
| All five | `includes/class-tj-frontend.php` → `add_shortcode('ticketjunkies', …)` → `TJ_Frontend::shortcode()` → `widget_html()` prints `<div class="tj-root tj-widget" data-tj-widget="…" data-tj-opts="…">` | `tools/wp-widgets.js` (built into `assets/tj-app.js`) `TJ_WIDGETS.*` | — |
| Search | same | `TJ_WIDGETS.search` → `searchFormHtml()` / `wireSearchForm()` in `public/app.js` | Organizer and venue lists from `GET /wp-json/tj/v1/search-options`. Searching opens the home page with `?q=&category=&organizer=&venue=&date=` |
| Weather | same | `TJ_WIDGETS.weather` → `infoBarHtml()`, `startHomeClock()` in app.js, `TJGeo.homeWeather()` in `public/maps.js` | `GET /wp-json/tj/v1/weather` (Open-Meteo), place from the visitor's area (`TJArea`) |
| Category filter | same | `TJ_WIDGETS.chips` | `TJ_Store::$CATEGORIES` (sent to the page as `META.categories`) |
| Event map | same | `TJ_WIDGETS.map` → `TJGeo.eventsMap()` in maps.js (Leaflet/OpenStreetMap, or Google Maps when a key is set) | `GET /wp-json/tj/v1/events` |
| Event grid | same | `TJ_WIDGETS.grid` → `card()` in app.js | `GET /wp-json/tj/v1/events` |

**Event database:** the `wp_tj_events` table (`id, organizer_id, status, starts_at, ends_at, created_at, data` JSON), read by `TJ_Store::events()`. Ticket types, prices and stock live inside each event's `data`. Orders are in `wp_tj_orders`. It is not a WordPress post type.

**Other shortcodes in the project:** `tj_flyer_slider` (class-tj-frontend.php), `tj_contact` (class-tj-pages.php), `tj_blog` (class-tj-blog.php), `tj_year` (class-tj-headfoot.php). No other `do_shortcode` or `shortcode_atts` use affects the home page.

**Elementor widgets already registered** by the TicketJunkies plugin (`includes/class-tj-elementor.php` + `includes/elementor-widgets.php`, group "🎟️ TicketJunkies"):
- the full screens (event page, checkout, dashboards, admin, login, register, scanner, ticket viewer, complete homepage)
- `tj_search`, `tj_chips`, `tj_grid`, `tj_map`, `tj_weather`, `tj_hero`, `tj_calendar`, `tj_cta`, `tj_slider`, `tj_past`, `tj_venues`, `tj_cities`, `tj_promo`, `tj_site_header`, `tj_ticketgen`, `tj_contact_form`, `tj_blog`

They existed, but the live home page wasn't using them, and their settings were thin. For example, the grid had no card or button styling and the categories had only an "All" label.

## 2. Elementor Loop Grid: investigated, not used

Loop Grid and Loop templates are **Elementor Pro** features, and they only list WordPress posts (a post type queried with `WP_Query`). TicketJunkies events are rows in their own table, not posts, so Loop Grid cannot read them without one of these:
- (a) copying every event into a hidden post type and keeping the copies in sync with sales and stock, or
- (b) a custom Pro query source.

Option (a) risks two copies of prices and stock disagreeing. Option (b) only works with Pro. The event cards also need live data that changes per visitor, which Loop templates can't do:
- the visitor's area
- the search box and category filter
- "Sold out" / "On sale soon"
- countdown clocks

So the cards are a dedicated widget (**TJ Event Grid**) that reads the real event database through the existing API and exposes the card design as Elementor settings.

## 3. What was built

### New plugin: **Ticket Junkies Elementor Widgets** (`ticketjunkies-elementor-widgets/`)

| Widget | Content settings | Style settings |
|---|---|---|
| TJ Hero Section | Heading, heading level, subtitle (rich text), search box on/off, placeholder, button wording, filters, lead text, buttons (wording, link, look, who sees it) | Background (colour / gradient / picture with position, size, repeat), Admin hero carousel on/off, overlay + strength, minimum height, padding, corners, alignment, gaps, content width, heading and subtitle fonts / colours / shadow, button colours (normal / hover), corners, padding |
| TJ Event Search | Placeholder, button wording, layout (stacked / side by side), clear-link wording, Category / Organizer / Venue / Date on/off and labels | Max width, box background, border, corners, shadow, padding, keyword box font / colours / corners, button font / colours / hover / corners / padding, field background / border / corners, label font / colour, filters per row (per device) |
| TJ Weather | Show weather, visitor's area or fixed place (name or lat/lng), °F/°C, forecast days 0–5, place name, sky, clock on/off, 24-hour, seconds, date, time zone | Bar background, border colours, corners, padding, alignment, text colours, time / date / temperature / forecast fonts, icon size, divider |
| TJ Category Filters | "All" on/off, wording, icon, standard icons, choose categories (reorder, rename, icon each) | Alignment, gap, space below, font, icon size, shape (square → pill), padding, border width, normal / hover / selected background, text and border colours, wrap or one swipeable line |
| TJ Live Event Map | Heading on/off and wording, heading while searching, which events, start place (visitor or fixed), zoom to all events, zoom level, map style, style buttons, map search box | Height (px / vh, per device), corners, border, shadow, marker colour / size / outline, heading and small text fonts / colours |
| TJ Event Grid | Which events, order (soonest, latest, featured, cheapest, dearest, A–Z), number of events, events per page + "Show more" wording, columns per device, visitor grid/list buttons or fixed layout, show/hide each card part (date, venue, organizer, countdown, price, button, category, share), ticket button wording (on sale / not on sale), heading, count, empty-result text | Card gap, card background, border, corners, shadow, padding, line spacing, hover lift, picture shape / fixed height / fit / backdrop, fonts and colours for name, date, venue, price, divider, ticket button colours (normal / hover), corners, padding, heading, "Show more" button |

All six appear under **Ticket Junkies** at the top of the Elementor panel. Each one also has Elementor's standard **Advanced** tab (margin, padding, responsive visibility, CSS classes, motion effects). Every setting changes the rendered output; the test below checks the main ones on the live page.

### Changes to the TicketJunkies plugin (needed so the settings do something)
These are all optional options. Without them everything looks and works exactly as before; the Node site was tested too.
- **Search form:** hide organizer / venue / date filters, labels, inline layout, clear wording.
- **Categories:** chosen list, order, names, icons, layout.
- **Weather:** °C, forecast days, place name / sky on/off, fixed place by name, 24-hour clock, seconds / date / zone on/off.
- **Map:** zoom, fit, map style, hide style buttons / search, marker colour, fixed start place.
- **Grid:** sort, events per page with "Show more", fixed layout, hide card parts, button wording.
- **Hero box:** a background picture chosen in Elementor replaces the Admin carousel and gets a readable tint.
- **Page sections:** a home page built with these widgets is no longer re-ordered by Admin → Page sections. Elementor decides.

### Home page migration (staging page 11 = the site's home page)
Pressing **TicketJunkies → Elementor Widgets → Rebuild the home page with Elementor widgets** builds:

- **Home page**
  - Clock & weather — *TJ Weather*
  - **Hero Section** — container with the brand gradient background (picture-ready)
    - Hero text & search
      - Hero heading — *native Heading*
      - Hero subtitle — *native Text Editor*
      - Event search — *TJ Event Search*
      - Hero buttons — *native Text Editor + native Buttons* (organizer-only "+ Create an event")
  - **Category navigation** — *TJ Category Filters*
  - **Event map & calendar** — *TJ Live Event Map*, TJ Calendar
  - **Event listings** — *TJ Event Grid*
  - **Ticket Generator** — native headings, text, images, button (from v2.0.89)
  - **More events, venues & cities** — TJ Flyer Slider, TJ Expired Events, TJ Venues, TJ Popular Cities

The old page is saved and **Undo** restores it. The header stays the existing Elementor header template.

## 4. Tests (staging, Elementor 4.4.2 free, WooCommerce 11.3.1)

Elementor editor acceptance test, **28/28 passed**:
- The home page opens in Elementor with live event cards.
- The panel shows the **Ticket Junkies** group first, with all six widgets.
- Every container is named. There are no Shortcode/HTML widgets and no shortcodes in Text Editors.
- The hero is a container background + Heading + Text Editor + TJ Event Search + Buttons.
- **Clicking the hero heading** in the preview opens *Edit Heading*. Typing in the Title box changed it.
- Changed through Elementor's own editing commands, then saved:
  - subtitle
  - hero picture
  - search button ("Find events") and hiding the Venue filter
  - category icons, shape and selected colour
  - map height 300 px and zoom
  - grid: 2 columns (1 on phones), 3 events, "Buy now", card colour, organizer line hidden
- **Reopened Elementor: every change was still there.**
- The public page showed every change. The 3 cards were the first 3 events from the event database API.
- Keyword search ("Comedy") and the Music category filter returned the same events as the database.
- Tablet (768 px) and phone (390 px): no sideways scrolling, correct columns, no script errors.

The regression results are listed in the release notes and the chat reply.

## 5. Parts that are still code-controlled (and why)
- **Inside the live widgets:** the card markup, map pins' pop-ups, calendar and weather are drawn by the TicketJunkies script from live data. Their look is set in Elementor; their structure is code. That is deliberate: it keeps prices, stock, "Sold out", countdowns and search working.
- **Calendar, Flyer Slider, Expired Events, Venues, Popular Cities:** these still use the existing TicketJunkies widgets with their existing settings. They were not part of this request.
- **Visitor area bar** ("Showing events in Nassau"): added automatically above the map/grid by the TicketJunkies script. It has no Elementor settings.
- **Header:** the existing Elementor header template with the *TJ Site Header* widget. Links come from Appearance → Menus.
- **App screens:** event page, checkout, dashboards, POS, scanner, reports. These are not part of this task.
- **Elementor Pro Loop Grid:** not used (see section 2).
