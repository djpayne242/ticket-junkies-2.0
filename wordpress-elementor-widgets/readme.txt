=== Ticket Junkies Elementor Widgets ===
Requires at least: 6.0
Requires PHP: 7.4
Stable tag: 2.0.101
License: GPL-2.0-or-later

Elementor widgets for the Ticket Junkies home page, with real Content and Style settings.

== What it adds ==
A "Ticket Junkies" group at the top of the Elementor widget panel:

* TJ Hero Section – heading, subtitle, background picture or colours, overlay, search box, buttons, size and spacing.
* TJ Event Search – placeholder, button wording, layout, which filters show (category, organizer, venue, date) and their labels, colours and fonts.
* TJ Weather – visitor's area or a fixed place, °F / °C, forecast days, place name, sky, clock (12/24 h, seconds, date, time zone), colours and fonts.
* TJ Category Filters – "All" button, which categories and in what order, names, icons, shape, spacing, normal / hover / selected colours.
* TJ Live Event Map – height per device, zoom, start location, map style, style buttons, search box, marker colour / size / outline.
* TJ Event Grid – columns per device, number of events, events per page ("Show more"), order, card layout, which card parts show, button wording, picture shape / height / fit, card background, border, corners, shadow, padding, fonts and colours.

TicketJunkies → Elementor Widgets has a button that rebuilds the home page from named Elementor containers
(Clock & weather, Hero Section, Category navigation, Event map & calendar, Event listings, Ticket Generator,
More events, venues & cities). The old page is saved first; "Undo" puts it back.

== Where the data comes from ==
Nothing is stored by this plugin except Elementor settings. Events, dates, venues, prices, ticket stock, orders,
check-out, payments, scanning, accounts, POS and reports all stay in the TicketJunkies plugin. The widgets print
the same live areas the [ticketjunkies widget="…"] shortcodes print and pass them the options chosen in Elementor;
the TicketJunkies script fills them from the event database through /wp-json/tj/v1/events.
The shortcodes keep working.

== Needs ==
Elementor (free is enough) and the TicketJunkies plugin 2.0.90 or newer (older versions ignore the new options).

== Install ==
Plugins → Add New → Upload Plugin → choose ticketjunkies-elementor-widgets.zip → Install Now → Activate.
Then TicketJunkies → Elementor Widgets → "Rebuild the home page with Elementor widgets", and purge LiteSpeed Cache.
