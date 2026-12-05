# TicketJunkies: Elementor conversion report (v2.0.89)

## 1. What I inspected

| Page | How it was built before | What it is now |
|---|---|---|
| About | WordPress blocks; the banner, the two card grids and the "Throwing an event?" box were raw HTML blocks | **Native Elementor**: containers + Heading, Text Editor and Button widgets |
| Contact Us | WordPress blocks; banner and 4 help cards in raw HTML; form = `[tj_contact]` shortcode | **Native Elementor** + the form as a registered **TJ Contact Form** widget |
| Terms & Conditions | WordPress blocks; banner and "On this page" box in raw HTML | **Native Elementor**: one named section per numbered heading (17) |
| Privacy Policy | Same as Terms | **Native Elementor**: one section per heading (12) |
| Refund Policy | Same as Terms, plus the "short version" box in HTML | **Native Elementor**: one section per heading (9) |
| Blogs | Only the `[tj_blog]` shortcode (banner drawn by code) | Banner = **native widgets**; posts = registered **TJ Blog Posts** widget |
| Home | Elementor, but the "Hosting an event? / Become an organizer" line and the whole **Ticket Generator** section were code widgets | Both rebuilt from **native widgets** (Heading, Text Editor, Button, 2 Image widgets); live features stay as TJ widgets |
| Header | Drawn by the plugin's PHP | Uses the **Elementor template "TicketJunkies Header"** |
| Footer | Drawn by the theme's PHP | Uses the **Elementor template "TicketJunkies Footer"** (Image, WordPress Menu and Text Editor widgets) |
| Event, Ticket Cart, My Dashboard, Organizer Dashboard, Admin Panel, Log In, Create Account, Your Tickets, Ticket Scanner | Elementor page with one TicketJunkies screen widget | Unchanged layout; sections named in the Navigator |
| Woo Cart / Checkout / My account / Shop | WooCommerce pages | **Not converted** (see section 3) |

## 2. What was converted

- **0 HTML widgets and 0 Shortcode widgets** remain on any converted page.
- Every heading is a **Heading** widget, every paragraph and list is a **Text Editor** widget, every button or link button is a **Button** widget, and the ticket pictures are **Image** widgets.
- Cards and boxes are **Flexbox / Grid containers**: 4 columns (or 3) on computers, 2 on tablets, 1 on phones.
- Every container has a clear name in **Navigator**, for example: Hero Section → Hero → Buttons, Our story, For fans → Cards → Card: Find what's on, Call to Action → Highlight box, and Ticket Generator → Ticket Generator text → Points → Point: Designed your way.
- Anchors such as `#refunds` and `#r-request` are kept on the headings, so "On this page" links and links from other pages still jump to the right place.
- Page addresses, titles, text, links and button destinations are unchanged.
- The look is kept. Colours, sizes and spacing come from light CSS on class names, and anything you set in Elementor's sidebar overrides it. Dark mode still works on these pages.
- **Hero backgrounds:** Elementor's own gradient (blue to orange) is used, so you can change it in **Style → Background**. The original had a slight purple middle tone that Elementor's two-colour gradient cannot copy, so the middle is a touch warmer.

## 3. What still depends on code, and why

| Item | Why it stays as a TicketJunkies widget | How you edit it |
|---|---|---|
| Event details & tickets, Ticket Cart / checkout, My Dashboard, Organizer Dashboard, Admin Panel, Log In, Create Account, Your Tickets, Ticket Scanner | Live app screens: logins, payments, QR codes, scanning and reports. They can't be made from static widgets. | Registered Elementor widgets with **Content** and **Style** controls (colours, fonts, buttons, cards). You can add Elementor widgets above and below each one. |
| Search box, category buttons, events map, calendar, events grid, flyer slider, expired events, venues, cities, clock & weather | Live data from your events, venues and cities | Registered widgets with their own Elementor controls (titles, limits, columns, colours). The content comes from **Admin Panel → Events / Venues / Cities**. |
| Header links (inside the Header template) | Each visitor sees different links (guest / buyer / organizer / admin), plus the cart count and the light/dark switch | The **TJ Site Header** widget in the Header template (logo, layout, cart, switch). Links: **Appearance → Menus → "TicketJunkies header"**, with **Show to** and **Look** on each link. |
| Contact form | Sends and stores messages, spam protection | **TJ Contact Form** widget (small print, colours, labels, button). Fields and topics: **TicketJunkies → Forms → Contact us**. |
| Blog posts list | Lists your latest posts with paging and topics | **TJ Blog Posts** widget (posts per page, topic buttons, large first post, card style) |
| WooCommerce Cart, Checkout, My account, Shop | WooCommerce's own blocks run payments. Elementor's free version has no WooCommerce widgets, and converting them would break checkout. | WooCommerce settings |
| Organizer-only button on the home page | "+ Create an event" shows only to organizers, and the "Become an organizer" link only to everyone else | Both are normal Button widgets. The show/hide rule is a CSS class (`tj-el-org-only` / `tj-el-hide-org`) under **Advanced → CSS Classes**. |

## 4. Safety

- **Undo:** the original of every page is kept. **TicketJunkies → Start here → Pages built with Elementor → Undo** puts everything back, including the old header and footer.
- **Already-built pages are left alone:** the conversion runs once, and skips a page that is already built in Elementor.
- **Choosing the header and footer:** they can be switched back in **Customize → Header** and **Customize → Footer design**.

## 5. Tests done (local copy of the site)

- **Editor:** every converted page and both templates opened in the Elementor editor with no errors. Every container is named, and there are no HTML or Shortcode widgets.
- **Editing:** on About, Contact Us, Home and the Footer, I selected a widget (its own settings panel opened), changed the text, a button's text, link and colour, and a section background, then saved. Each change appeared on the live page. The test edits were then undone.
- **Look:** compared before and after at 1280 px (computer) and 390 px (phone).
- **Links and images:** links checked, no missing images, no sideways scrolling on phones.
- **Not tested:** your live website (the conversion runs there the first time an admin opens wp-admin after the update).

## 6. Files

- `ticketjunkies-wordpress-plugin.zip`: the plugin with the converter and the two new widgets. Install it with **Upload Plugin → Replace current with uploaded**.
- `ticketjunkies-elementor-templates.zip`: every rebuilt page and the header and footer as Elementor template files, if you want them on another site. Import with **Templates → Saved Templates → Import Templates**.
