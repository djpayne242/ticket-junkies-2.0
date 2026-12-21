# 🎟️ TicketJunkies.com — 2.0

An Eventbrite-style ticketing website for **DJ Payne / Dj Payne Events** in Nassau, Bahamas. People discover events and buy tickets; organizers create events and sell tickets; you run everything from the Admin Panel.

This repository has **two versions of the same website**:

| Folder | What it is | Use it for |
|---|---|---|
| [`wordpress-plugin`](wordpress-plugin) | The **WordPress + Elementor** version (a plugin) | Running TicketJunkies on your WordPress site |
| [`dist/ticketjunkies-wordpress-plugin.zip`](dist/ticketjunkies-wordpress-plugin.zip) | The same plugin, ready to upload | **Plugins → Add New → Upload Plugin** in WordPress |
| [`html-snippets`](html-snippets) | Copy-and-paste HTML and shortcodes for every piece of the site | Elementor *HTML* widgets or WordPress *Custom HTML* blocks |
| [`node-site`](node-site) | The original stand-alone website (Node.js) | Hosting without WordPress (Render, Railway, a VPS…) |
| [`mobile-app`](mobile-app) | The **App Store / Google Play** app (Capacitor) | Publishing TicketJunkies as a phone app (see its README) |
| [`wordpress-theme`](wordpress-theme) | The TicketJunkies WordPress theme (updates from GitHub with the plugin) | Everyone using WordPress |
| [`wordpress-child-theme`](wordpress-child-theme) | TicketJunkies Child: put your own customisations here | Everyone using WordPress |
| [`tools`](tools) | Build scripts that turn the Node site's pages into the plugin | Developers only |

## What's new in 2.0
TicketJunkies 2.0 is the fresh home for the project. It starts from everything that was built in the original **ticket-junkies** repo (up to v1.3.8) and carries on from here.

- **New update channel:** the WordPress plugin now checks **this** repository (`djpayne242/ticket-junkies-2.0`) for updates. Install the 2.0.0 zip once; after that, updates arrive here automatically.
- **Includes v1.3.7 and v1.3.8** (not yet on the live site, which runs 1.3.6): weather, map, events and calendar follow the visitor's location; secure payment section with Visa / Mastercard / Amex logos; My Tickets / My Dashboard menu link in a green box.
- Everything else (ticket scanner, shopping cart, organizer and admin dashboards, mobile app) is carried over unchanged.

## What's new in 3.0.50 — Organizer Dashboard menu in A–Z order

- The Organizer Dashboard menu is now in alphabetical order (Attendees, Coupon codes, Door Scanner, Door Scanner Staff, Email your guests, Guest List, Printed Tickets, Request a payout, RSVP, Staff Badges) in every layout. Even spacing kept in all four layouts.

## What's new in 3.0.49 — Attendees: download, print, share and edit

- Organizer Dashboard → 🎫 Attendees: each order now has **⬇ Download** (PDF of all its tickets), **🖨️ Print**, **🔗 Share** (WhatsApp, email, text, copy link, or the phone's share menu) and **✏️ Edit**; each ticket has its own **⬇ PDF** and **🔗 Share**.
- Edit changes the buyer's first and last name, email and mobile number, and the name on each ticket. QR codes stay the same, so tickets already sent keep working; the door list, search and PDFs show the new names.
- Refunded orders can't be shared or edited. Organizers only reach their own events' orders; admins reach all.
- FAQ: the Attendees answer mentions Download, Print, Share and Edit.
- Release zips are named with the version: TicketJunkies-Plugin-3.0.49.zip and TicketJunkies-Theme-3.0.49.zip (folders inside unchanged). The plugin and theme updaters accept the new names and the old ones.

## What's new in 3.0.48 — Organizer Dashboard → 🎫 Attendees

- New **🎫 Attendees** item in the Organizer Dashboard menu: one search across all your events by name, email, phone, ticket code or order number, with an event filter. Each order shows its event, buyer contact and every ticket (seat, holder, checked in or not).
- **📤 Resend tickets** by email, text or both. The email and mobile number are filled in from the order and can be corrected for that send. The same tickets and QR codes are sent; refunded orders can't be resent; up to 5 resends per order every 15 minutes. If texting isn't connected on the site, the form says so.
- Organizers see their own events; admins see every event. Door scanner staff and buyers have no access.
- FAQ: new question "How do I find an attendee and resend their tickets?".

## What's new in 3.0.47 — Event-name links removed

- The unused **🔗 Event links** card (event-name links like afro-nights-party.ticketjunkies.com) is removed from Admin → Settings, with its settings, routes and saved option. It needed wildcard DNS and SSL at the host and was never switched on.
- Share links, Copy link, QR codes and organizer emails keep using the normal event link: ticketjunkies.com/event/<event-name>/.
- FAQ: "Where do I find my event link and QR code?" no longer mentions event-name links (updated once when you open the WordPress Dashboard).

## What's new in 3.0.46 — Guest List in the Organizer Dashboard menu

**Organizer Dashboard menu**
- New **📋 Guest List** item in the dashboard menu (all four layouts). It opens a page listing your events (upcoming first, past and cancelled folded away, with a search box); press **👥 Open guest list** next to an event.
- The **Sidebar** layout's menu now has the Admin Panel menu's hover and scrolling: the item under the mouse grows and glows and its neighbours grow a little, every item shows at once with no scroll bar inside the menu, and on screens tall enough the menu stays in view while the page scrolls (now also on WordPress).
- FAQ: "How do I make a guest list for my event?" mentions the new menu item (updated once when you open the WordPress Dashboard).

## What's new in 3.0.45 — Guest List share menu fix

**Guest List: Share menu fix**
- In the 📤 Share menu, the WhatsApp, Email and Text message items showed in link blue while the others were white. All items now look the same.

## What's new in 3.0.44 — Organizer Guest List

**New: Organizer Guest List (organizers and admins)**
Every event now has its own **👥 Guest list** page. Open it from **My Events** (👥 Guest list next to the event), **Admin Panel → Events**, the event's **Attendees** page, or **Manage list** in the Ticket Scanner.
- **Build the list:** add each guest's name, extra guests (+1, +2…), a note (VIP, DJ, press, table 4…) and an optional email. **📋 Paste many names** adds a whole list at once, one name per line (`Jasmine Rolle, +2, VIP`). Edit or remove a name any time.
- **Only organizers and admins can change it.** Organizers can change the lists for their own events; admins can change any event's list. Door scanner staff can see the list and check people in, but can't add, edit or remove names. Ticket buyers can't open it.
- **Totals:** names, people (including extra guests), checked in and still to arrive. Search, plus Everyone / Not checked in / Checked in tabs.
- **Manual check-in:** tap **Check in** next to a name (and **Undo** if needed), on the Guest List page or in the Ticket Scanner.
- **🖨️ Print:** a clean, A–Z printed list with tick boxes, extra guests, notes and the totals, ready for the door.
- **📤 Share:** send the list by WhatsApp, email or text message, use your phone's own share menu, copy it, or download it as a spreadsheet (CSV).

**Ticket Scanner:** the guest list is still shown under the camera with search and manual check-in. Organizers and admins also get **🖨️ Print**, **📤 Share** and **Manage list** buttons there.

**FAQ:** new question "How do I make a guest list for my event?" (added once when the dashboard is opened).

## What's new in 3.0.43 — What's Happening in Your Town removed

**Removed: "What's Happening in Your Town"**
The whole feature is gone from the website:
- **Home page:** the "What's Happening in Your Town" section is gone (the Ticket Generator is followed by Seated events again, as before 3.0.37).
- **Admin Panel:** the **Your Town** menu item and page are gone, along with its entry in Settings → Page sections.
- **Elementor:** the "TJ What's Happening in Your Town" widget is gone.
- **Site data:** its data addresses and its saved settings (title, layout, descriptions and Find out more links) are deleted.
- **FAQ:** the question "How do I find events in my town?" is removed.

When the WordPress Dashboard is opened once after updating, the site takes the widget off your live home page (the previous layout is kept as a backup), deletes the section's saved settings and removes the FAQ question.

Everything else is unchanged, including the Ticket Scanner settings from 3.0.41/3.0.42.

## What's new in 3.0.42 — Ticket Scanner settings layout fix

**Ticket Scanner settings: layout fix**
- In Admin Panel → Settings → 🎟️ Ticket Scanner, some on/off rows were centred while others were on the left. Every row now lines up on the left.

## What's new in 3.0.41 — Ticket Scanner settings

**New: Admin Panel → Settings → 🎟️ Ticket Scanner**
Control how the Ticket Scanner works on every phone at the door. For each feature, you also choose whether the people scanning tickets may change it on their own phone.
- **🔊 Sound:** beep on or off and a **volume** slider (0–100%), with a ▶ Test sound button. Good tickets get a high beep, bad ones a low buzz.
- **📳 Vibrate:** on or off, with a **strength** (Light, Normal or Strong). One short buzz for a good ticket, two long buzzes for a bad one. Works on most Android phones; iPhones don't let websites vibrate.
- **🔦 Flashlight:** show a Flashlight button under the camera, and optionally turn the flashlight on by itself when scanning starts. Works with the back camera on most Android phones; the button stays hidden on phones that don't support it (iPhones). Turning the button off turns the flashlight off completely.
- **📷 Camera:** start with the **back** or **front** camera, and show or hide the **Switch camera** button.

**On the scanner:** new **Vibrate on/off** and **Flashlight** buttons and a **volume slider** next to Sound on/off, shown only where the admin allows. Each phone remembers its own choices (sound, volume, vibration, flashlight, camera).

**FAQ:** new question "Can I change the scanner's sound, vibration, flashlight or camera?" (added once when the dashboard is opened).

## What's new in 3.0.40 — Your Town admin: saving fix

**Fix: changes in Admin Panel → Your Town ("What's happening in your town") not saving**
- **The Save button could be missed.** It sat at the very bottom of the page, under every event's description box, and on the WordPress site it couldn't stay pinned to the screen. Changes made at the top were easy to leave unsaved.
  - A **Save bar** now shows "● Unsaved changes" as soon as you change anything, and "✓ All changes saved" after saving.
  - A floating **💾 Save changes** button appears whenever there are unsaved changes and the Save bar is off-screen or covered by the cookie notice.
  - The browser now warns you before you close or leave the page with unsaved changes.
- **Saves are double-checked.** After saving, the page checks that the server really kept every setting and description. WordPress now reads this section's settings straight from the database (a stale cached copy can't hide a change), checks the save really stuck, and tries once more if it didn't.
- **A failed save always shows a message.** If the server or the database refuses a change, a red message at the top says so, and the Save bar shows "✗ Not saved", instead of looking as if nothing happened.

No FAQ changes.

## What's new in 3.0.39 — Your Town: flyers, descriptions, Find out more links and layouts

**"What's Happening in Your Town": flyers with descriptions and Find out more links**
- **Location buttons removed.** The City / Town / County / State / Island buttons, the place buttons (Nassau, Bahamas…), the "events in Nassau" heading and the **Venues in Nassau** list at the bottom are gone. The section now just shows the flyers of upcoming events.
- **Description under each flyer** with a **Find out more** button. Each event gets its own description (up to 400 characters) and its own link (a full web address, a page on this site, or an app page). Outside links open in a new tab; with no link, the button opens the event's page.
- **Choose how the flyers show** (Admin Panel → Your Town → How the flyers show):
  - **Layout:** Grid (rows of flyers), List (flyer with the description beside it) or Carousel (one row that slides sideways, with arrows).
  - **Flyers per row:** 2 to 6 on big screens (tablets show up to 3, phones 2).
  - **Flyer fit:** Whole flyer (never cropped) or Fill the box (edges may be cropped).
  - A small preview shows the chosen layout as you change it.
- Admin Panel → Your Town lists every upcoming event with a box for its description and its Find out more link. New events appear on their own; finished ones drop off.
- The default line under the title is now "Upcoming events near you".

**FAQ:** "How do I find events in my town?" now describes the flyers and the Find out more button (applied once when the dashboard is opened).

## What's new in 3.0.38 — Your Town shows event flyers

**"What's Happening in Your Town" now shows event flyers**
- Each event in the section now shows as its **flyer** instead of an event card. The whole flyer shows, never cropped; tall, square and wide flyers all fit, with a soft blurred backdrop. **Tap a flyer to open the event** and get tickets.
- Events with more than one date show a "+N more dates" tag on the flyer.
- Events without a flyer yet show their coloured cover with the event name and date.
- Phones show two flyers per row.

**Admin Panel → Your Town:** new **"Show events as"** choice, **Flyers** (the new default) or **Event cards** (the old look with picture, date, venue and price).

**FAQ:** "How do I find events in my town?" now mentions the flyers (applied once when the dashboard is opened).

## What's new in 3.0.37 — What's Happening in Your Town

**New home page section: "What's Happening in Your Town"**
- Sits on the home page **between the Ticket Generator and Seated events**.
- Visitors pick how to group events, **City, Town, County, State or Island**, then tap a place to see its upcoming events (normal event cards) and the venues there. The site remembers their choice. No account needed.
- **Syncs on its own:** every city used by your events and venues becomes a place automatically, with counts of upcoming events, events and venues.
- Known Bahamas places are filled in for you (for example Nassau → island New Providence, Freeport → Grand Bahama), plus common US cities and Caribbean islands.

**New Admin Panel menu: Your Town**
- Turn the section on or off and change its title and the text under it.
- Turn each grouping on or off, rename it (for example State → Country) and change the order of the buttons.
- Pick which grouping shows first, how many events show at a time ("See all" shows the rest), and whether to show venues.
- **Places table:** set each city's town, county, state and island. Use "Show as" to join different spellings of one city. New places are marked **New**.
- The section can also be moved or hidden in Settings → Page sections, and there is a new **TJ What's Happening in Your Town** Elementor widget.

**FAQ:** new question "How do I find events in my town?" (added once when the dashboard is opened).

## What's new in 3.0.36 — Log-in timer fixes

**Log-in timer fixes: no more being logged out while you're using the site**
- **Busy on one page no longer counts as "away".** The page now checks in with the server every couple of minutes while you move the mouse, type or scroll. Before, only loading data counted, so spending 15+ minutes on one page (for example filling in the event form) could log you out on your next click.
- **An out-of-date security code no longer looks like being logged out.** When a page has been open for a long time, or you logged in again on another tab, the site quietly fetches a fresh code and repeats the request instead of showing you as logged out. Only the site's own pages can get a fresh code.
- **The server gives a short grace period** (2½ minutes) on top of the no-activity limit, so it never logs someone out a moment before the page's own 1-minute warning would.
- **Admin → Settings → Log in & security:** when "Log out automatically after no activity" is on, a warning now explains that it logs people out sooner than "Keep people logged in for", and that **Never (off)** keeps everyone logged in for the full time.

**FAQ:** "How long do I stay logged in?" now explains the no-activity timer (applied once when the dashboard is opened).

## What's new in 3.0.35 — Clickable event sponsors, full-width event map

**Event page sponsors: more details, and clickable**
- Each sponsor in the event page's **Sponsors** box (right-hand column, under Add to calendar) now shows more: logo, name, an **Event sponsor** label, the sponsorship description, an **About** line from the sponsor's saved profile, website / email / phone and social media buttons.
- When an organizer picked a saved sponsor but left some details blank, the missing details are filled in from **Admin → Settings → Sponsors**, so the box is never bare.
- **Tap a sponsor** (its logo, name, card or the **View sponsor page →** button) to open that sponsor's own page, with Email / Call / Visit website buttons, About, Contact, and a new **Sponsoring** link back to the event.
- Sponsors an organizer typed in themselves (not in the saved list) get a sponsor page too.

**Event page map stretches across the page**
- The **Venue & Directions** map now runs straight across the full width of the page, under both columns, instead of sitting in the left column. It is also taller on computers.

**FAQ:** sponsor answers updated (applied once when the dashboard is opened).

## What's new in 3.0.34 — Event sponsors in the right-hand column

**Event sponsors move to the right-hand column**
- On the single event page, the event's **Sponsors** now sit in the right-hand column, directly under **Add to calendar** (after the tickets and Share box), instead of under the organizer.
- Each sponsor shows its logo, name (linked to its website), short description, website / email / phone and social media buttons, in a box styled like the other right-hand boxes.
- When the right-hand column gets taller than the screen (for example with several sponsors), it stops following the page as you scroll, so every sponsor can always be reached.
- On phones and small tablets the sponsors box comes after Add to calendar, in the same order.

**FAQ:** "Can I show my sponsors on my event?" updated.

## What's new in 3.0.33 — Admin organizers list fits its box

**Admin → Organizers list always fits its box**
- The organizers table no longer needs scrolling left and right. Columns have fixed widths that always match the box, so every organizer's name, contact, linked account, events, tickets sold and buttons stay inside it.
- Long names, emails, website links and notes wrap onto extra lines inside their own column instead of stretching the table. Ordinary words are never split; only very long emails or links break where they must.
- The Edit / In carousel / Page / Delete buttons wrap neatly (on tablets they stack in one column). On phones each organizer is still shown as its own card.
- Works the same for any future organizer, however long their details are. Tested at 360–1600 px on Node and WordPress with a deliberately extra-long organizer.

No FAQ change.

## What's new in 3.0.32 — Every organizer in the carousel, saved sponsors, sponsor pages

**Organizer carousel shows every organizer**
- New organizers now appear in the **Our Organizers** carousel on the home page straight away, even before their first event. Before, only organizers with an upcoming published event were shown, so newly added organizers were missing.
- Organizers with upcoming events still come first. If you prefer the old way, choose **Which organizers → Only organizers with upcoming events** in Admin → Organizers; your choice is kept.

**Sponsors**
- **Choose from saved sponsors:** the Sponsors section of the Create/Edit Event and Pay-Per-View forms has a **Choose from saved sponsors** list (the sponsors in Admin → Settings → Sponsors). Picking one adds it with its logo and details filled in. **+ Add a new sponsor** is still there for anyone else.
- **Sponsor pages:** tapping a sponsor logo on the home page opens that sponsor's own page: logo, About, and Contact (email, phone, website, social media) with Email / Call / Visit website buttons.
- **Fixed (from 3.0.31):** the ✕ that removes a sponsor in the event form could remove a ticket type instead. Sponsor and ticket buttons are now kept apart.

**FAQ:** updated "How do I get into the Organizers carousel on the home page?" and "Can I show my sponsors on my event?", and added "How do I contact one of the sponsors on the home page?" (applied once when the dashboard is opened).

## What's new in 3.0.31 — Sponsors

**Sponsors**
- **Event and Pay-Per-View forms:** a new **🤝 Sponsors** section in step 1 (Event details). For each sponsor: name, short description of the sponsorship, and optional logo, email, phone, website and social media handles (Instagram, Facebook, X, TikTok, YouTube). Up to 20 per event.
- **Event page:** the event's sponsors show in the left column, directly under the organizer, in the same card style (logo, name, description, contact links, social buttons).
- **Home page:** a new **Sponsors** section just under the calendar. It shows 4 logos at a time (up to 8 can be set) and swaps them as a group every few seconds with a different transition each time (fade, zoom, slide, flip, blur). Tapping a logo opens the sponsor's website when it has one. On WordPress this is the new **TJ Sponsors** Elementor widget; it is placed under the calendar on the home page automatically the first time the dashboard opens after the update.
- **Admin → Settings → 🤝 Sponsors:** turn the section on or off, choose how many show at a time, the seconds per group and the effect (or Mix), and manage the sponsor list: add, edit, hide (Show switch), reorder, remove, upload logos and set a dark background for light logos.
- **Starter sponsors:** 20 sponsors are set up from the supplied logos, ready for their details to be filled in.

**FAQ:** new question "Can I show my sponsors on my event?" under Creating an event (added once when the dashboard is opened).

## What's new in 3.0.30 — Tickets keep their colour in the cart

**Tickets keep their colour in the cart**
- Each ticket type keeps the colour it has on the event page (Ticket 1 orange, Ticket 2 blue, Ticket 3 green…) when it goes to the **cart**: the ticket line gets the coloured bar, tint and dot, and its products and attendee boxes ("Ticket 1 · Bleacher Seat"…) get a matching colour line, so buyers can see which details belong to which ticket.

No FAQ change.

## What's new in 3.0.29 — Ticket colours and better ticket row box sizes

**Event form: better box sizes in the ticket row**
- **Price** and **Max per person** are a little narrower, and **Visibility** is wider, so "🌐 Public — on sale" / "🔒 Private — hidden" shows in full. "(optional)" in the labels is a little smaller so every label still fits on one line.

**Each ticket type has its own colour**
- In the event form every ticket (Ticket 1, 2, 3…) has its own colour: a colour bar down the left, a light tint and a coloured dot next to "Ticket 1".
- On the event page each ticket in the **Tickets** box gets the same colour, so buyers can tell ticket types apart at a glance.
- Colours go in order: orange, blue, green, purple, pink, teal, gold, red (then start again). Moving a ticket up or down moves its colour with its position.

No FAQ change.

## What's new in 3.0.28 — Event form: ticket rows on one straight line

**Event form: ticket rows on one straight line**
- In Create / Edit event → Step 3 → Tickets, every ticket's boxes now sit on one straight line: **Ticket name, Ticket type, Price, Quantity, Max per person, Visibility, Cancel and Delete**. All labels are on one line at the same height, and every box and button is the same height.
- The **"Buyer pays…"** note now sits underneath the price instead of pushing the price box up.
- **Cancel** and **Delete** sit side by side, level with the boxes, instead of stacked.
- The row uses the full width of the form (it used to leave empty space on the right).
- Smaller laptops and tablets (1001–1279px wide) and donation tickets (which have an extra "Suggested" box) get two neat straight lines. Phones keep one box per line.

No FAQ change.

## What's new in 3.0.27 — Checkout total fix (nothing extra added to a ticket purchase)

**Checkout total fix: nothing extra is added to a ticket purchase**
- An unpaid **printed-tickets request** (organizer/admin → Printed Tickets → Pay, then leaving without paying) stayed in the WooCommerce cart and was added to the next ticket purchase. Example: a $20 ticket + $2 service fee showed **$82** at checkout because a $60 printed-tickets request was still in the cart.
- Buying tickets now always starts the secure checkout with only those tickets and their service fee. Anything else left in the cart from before is taken out.
- Paying for printed tickets works the same way: its checkout shows only the printed tickets. The request stays **Awaiting payment** on the Printed Tickets page and can be paid from there any time.

**FAQ**: new question "I didn't finish paying for my printed tickets. Where did they go?".

## What's new in 3.0.26 — Secure checkout: Verify it's you (email or text) on every visit

**Secure checkout: "Verify it's you" with Email or Text message is back on every visit**
- Each time a buyer opens the secure checkout page, the 🔐 **Verify it's you** box starts with the **✉️ Email / 💬 Text message** choice and **Continue to payment**. Before, someone who had verified in the last 2 hours only saw "✅ Verified" with no choice, which looked like the step had disappeared.
- The **I'm not a robot** box now stays hidden until the buyer is verified, then appears right under **Place order** in the same box (v3.0.25 left it on its own under the verify box).
- On narrow phones the robot check shrinks to fit inside the box instead of sticking out on the right.

**FAQ**: updated "Why was I sent a verification code at checkout?" and "What is the security check when I sign up or pay?".

## What's new in 3.0.25 — Secure checkout: robot check right under Place Order

**Secure checkout: the robot check sits right under Place Order**
- On the WooCommerce secure checkout page, Google's **I'm not a robot** box now sits right under the **Place Order** button, in the same box, instead of in a separate "Security check" box above it. The box line reads: Tick "I'm not a robot" below, then press Place Order.
- The box border turns green once you're verified and red if an order was refused, as before.
- Works on the block checkout and the classic checkout, on phones (the order total, Place Order and the robot check share the one box) and computers.

**FAQ** — updated "What is the security check when I sign up or pay?".

## What's new in 3.0.24 — Ticket texts: one short link to your ticket & QR code

**Ticket texts: one short link to your ticket and QR code**
- Ticket texts now have just **two links**: **Your ticket & QR code** (view, download or save, no account needed) and **My tickets (log in)**. Attendee texts have just the one ticket link.
- The links are short (`ticketjunkies.com/tk/…`) with no underscore. Before, phones cut the long link at the `_` in the order number, so tapping it opened a broken page.
- Removed the separate PDF link and the QR picture (Twilio turned the picture into an extra `p.twil.io` link on many phones).
- The ticket page the link opens shows the **QR code first**, with **⬇ Save QR code** (PNG image) and **⬇ Download ticket (PDF)** right under it. The buyer's full-screen tickets page has a Save QR code button on every ticket too.

**FAQ** — updated "Where are my tickets?".

## What's new in 3.0.23 — Tickets by text: straight to the ticket, QR + PDF, no login; send a ticket

**Tickets by text: straight to the ticket, with the QR code and PDF. No login needed.**
- **Buyer's text**: a link that opens all their tickets with no account or login, a link to the PDF, and the QR codes as pictures (on phones and numbers that can receive pictures; otherwise the text still arrives without them).
- **Each attendee gets their own text**: when a ticket has its own mobile number, that person gets a text with *their* ticket only, with a link that opens it straight away (QR code, name, Download my ticket (PDF)), the PDF link and the QR picture. They never see the buyer's other tickets or details. (Each attendee already got their own email with the PDF attached.)
- **📤 Send a ticket** (new): in My Dashboard and on the full-screen tickets page, the buyer picks a ticket, types the person's name and mobile number and/or email, and sends it. The person gets the text and/or email with their own ticket link, QR code and PDF, and is saved as that ticket's holder.
- Each person's ticket link is protected by its own secret key: it opens only that one ticket.

**FAQ** — updated "Can I buy tickets for my friends?" and "Where are my tickets?", and added "How do I send a ticket to someone after I buy?".

## What's new in 3.0.22 — Ticket link in text messages fixed

**Fix: ticket link in the text message said "Page not found"**
- The "Your QR tickets" link in ticket texts (and the "View my tickets" button in emails) is now a plain address, `…/ticket/?order=…&k=…`. The old link used a `#`, which some phones, messaging apps and link shorteners cut off or changed into `%23`, so the page opened without the order and showed "Page not found".
- Links in texts already sent keep working, including ones where the `#` arrived as `%23`.
- Opening the ticket page without an order now goes to **My Tickets** (log in first) instead of "Page not found".

## What's new in 3.0.21 — Admin side menu: bigger, Dock-style hover glow

**Admin Panel side menu: bigger and easier to see**
- Bigger, easier-to-read menu: larger names (about 16 px) and icons, and a wider menu column.
- **macOS Dock-style hover**: the item under your mouse pops out and glows orange (its icon lights up too), and the items next to it grow a little, so you always know which section you are about to open. The section you are in stays highlighted in blue.
- Still shows every item at once with no scroll bar inside the menu. On taller screens it stays in view while you scroll the page; on shorter laptop screens it scrolls with the page.
- People who turn on "reduce motion" on their computer get the glow without the movement.

## What's new in 3.0.20 — Service fee: buyer or organizer pays; admin fee off per event

**Service fee: you choose who pays it**
- **Organizers** pick who pays the service fee on each event (step 3 of Create/Edit event → **💳 Service fee**):
  - **🧾 Buyer pays the fee**: added on top of the ticket price, as before (the default).
  - **🤝 I pay the fee**: buyers pay exactly the ticket price; the fee comes out of the organizer's ticket money.
- **🧮 Price helper**: type the total buyers should pay (e.g. $20) and it suggests the ticket price that, with the fee added, comes to that total. **Use** puts it on a ticket. Each ticket price also shows what the buyer pays and what the organizer gets.
- **Admins** can turn the service fee off for any single event: **💳 Fee: on/off** on Admin → Events, or the **Charge a service fee on this event** tick box on the event form (admins only).
- Event page, cart, WooCommerce checkout, order emails, reports and spreadsheets all follow the event's fee setting. Fees an organizer pays are shown as **Fee paid by organizer** and taken off **Your earnings**; admin totals count them as platform fees.

**Admin Panel side menu**
- Every item in the Sidebar layout now shows at once (Cities, Cookie Settings … Users, Venues), with no scroll bar inside the menu. On screens tall enough it stays in view while you scroll the page.

**Phones: smaller search box**
- On phones the home page search shows just the search box, **⚙️ Filters** and **Search**; one tap on ⚙️ Filters opens all the filters. Tablets and computers are unchanged (all filters open). Filters already in use stay open.

**FAQ** — updated answers about the service fee, a new "Can buyers pay one round price, fees included?" answer, and the phone search.

## What's new in 3.0.19 — Phones: buttons no longer stuck together

- **You're going! page** (after buying or registering): **Go to My Dashboard**, **Download tickets (PDF)** and **Find more events** now sit in their own row with space between them; on phones they stack as equal, full-width buttons 12 px apart instead of touching.
- Same spacing for the buttons under the multi-event order summary.
- New phone/tablet check for buttons that touch, run on every page of ticketjunkies.com at 360–1024 px.

## What's new in 3.0.18 — Phones & tablets: no more clashing at the bottom of the page

- **Popular cities (and every other TicketJunkies Elementor widget) no longer spill over the next section and the footer** on iPhones, Android phones and tablets. Elementor measured tall widgets too short inside column boxes; TicketJunkies widgets now always take the full width of their column, so they get their real height.
- **Green ↑ Back to top button**: no longer covers the last footer links on phones and tablets (the footer gets room under it), and stays hidden while the cookie notice is open (it covered **Accept all**).
- **Expired events band**: flyers load straight away and keep their space, so the **Event ended** badge no longer sits on top of the date while a flyer loads.
- Checked on all pages of ticketjunkies.com at 360, 390, 412, 440 (Android & iPhone), 768, 820 and 1024 px (tablets).

## What's new in 3.0.17 — Search filters show by default, Event filter

- **Home page search shows every filter by default**: Event, Category, Organizer, Venue, Date and Price are open straight away (one row on desktop, two columns on phones). **⚙️ Filters** still hides / shows them.
- **New Event filter**: pick an event by name (lists upcoming published events; all dates of a series show). Works in the search, the events list and the API (`?ev=<event name>`, not case-sensitive).
- FAQ updated (live page updates once when an admin opens the WordPress dashboard; old page in post meta `_tj_faq_before_317`).

## What's new in 3.0.16 — Search filters & price, move a deleted organizer's data, pages tidied up

- **⚙️ Filters button in the search**: the home page search keeps just the search box until you press **⚙️ Filters** (category, organizer, venue, date and the new **Price**). A small number shows how many filters are on.
- **Search by price**: Any, Free, Under $25, $25 – $50, $50 – $100, $100 and up, or **Custom range…** (your own lowest / highest). Works on the home page search, the events search and the API (`?price=free`, `?price=10-30`, `?price=100-`). Matches any public ticket type; events with no tickets count as free.
- **Live Events on the Map**: a **⚙️** button next to the map search filters the pins (and search results) by price and category, with a count and **Clear filters**.
- **Delete an organizer → move their data**: the delete dialog (Users and Organizers) now asks what happens to their events and data: keep it in 🗄️ Deleted accounts (as before), or **move it to another organizer or admin**. Moved: events (with tickets, orders and sales; organizer name updated), coupons, email campaigns, door scanner staff, staff badges, printed-ticket orders and POS products & sales. The new owner gets an email. Payout requests stay in the archive. The archive card shows where everything went.
- **Pages tidied up (site check)**: WooCommerce product pages go to the event page (printed-ticket product → Organizer → Printed tickets); the Shop and product categories go to the home page events; leftover `ticket-cart-2` copies go to the real Ticket Cart; empty cart says **Browse events**; an empty Thank You page shows a TicketJunkies thank-you card with the site footer; **wp-login.php** and the My Account login / lost-password forms use the dark TicketJunkies look with one show-password button; no empty strip under the WordPress toolbar for logged-in admins; coupon filter fits phones. Admins can still open the raw WooCommerce page with `?tj_raw=1`.
- FAQ updated (live page updates once when an admin opens the WordPress dashboard; old page in post meta `_tj_faq_before_316`).

## What's new in 3.0.15 — Collapsible settings, stay logged in, deleted accounts archive, security check look, event-name links

- **Admin → Settings: minimize / expand** every section (− / + on each title, or click the title), plus **Minimize all / Expand all**. Remembered per browser.
- **Delete any account, keep the data**: deleting an organizer or user (also one with orders or sales) removes the login and the organizer profile, but keeps orders, tickets, events and sales for admins in **Users → 🗄️ Deleted accounts** (original email, phone, role, who deleted it, saved profile). The email is free to sign up again. Events with sales stay live; upcoming unsold events are taken offline (draft); door scanner staff are removed.
- **Stay logged in**: the log-in form and a new **🔐 Log in & log out** page (My Dashboard / phone menu) let everyone choose: until I log out, 1 hour, 8 hours, 1 day, 7 days or 30 days, and/or **log me out when I close my browser** (never past the site limit). Also **Log out my other devices**.
- **reCAPTCHA in the TicketJunkies look**: Google's box (real 304×78, light/dark) now sits in a themed 🛡️ Quick security check panel that turns green when verified; WooCommerce checkout box matches.
- **Event-name links**: `afro-nights-party.ticketjunkies.com` (Admin → Settings → 🔗 Event links, off until switched on; needs a wildcard DNS record, wildcard subdomain and wildcard SSL at the host; built-in **Test my setup**). Share button, event QR codes and emails use it; opening it goes to the event page. /event/… links keep working.
- FAQ updated (live page updates once when an admin opens the WordPress dashboard; old page in post meta `_tj_faq_before_315`).

## What's new in 3.0.14 — Event link & QR, logo in every QR code, show password, linked account delete

- **Event link & QR code for organizers**: when an event is created, the organizer's "event created" email includes the event's own link and QR code (PNG attached), and a **🎉 Your event is saved** pop-up shows them right away. **🔗 Link & QR** in My Events and Admin → Events opens it any time: copy the link, **⬇ Download PNG** or **⬇ Download SVG**, share. Private RSVPs use their invite link (only shown with the invite key or to the organizer); drafts work once published. Routes /qr/event.png|svg?id=…[&k=…][&dl=1] (WP: tj/v1/qr/event.png|svg).
- **TicketJunkies logo in the middle of every QR code** (tickets, RSVP passes, staff badges, printed tickets, e-ticket PDFs, event QR codes). Codes now use error correction level H so they still scan (checked with the door scanner's reader); very long texts fall back to level M without the logo. Logo file: qr-logo.json (Node) / includes/qr-logo.json (WP).
- **Show password**: every password box has a 👁 button to show / hide what was typed (log in, sign up, reset, admin user forms, door scanner invite, SMTP and stream settings).
- **Linked account delete**: an organizer's login account and organizer profile are deleted together. Admin → Organizers → Delete on a linked profile also deletes the account; Admin → Users → Delete (and WordPress → Users) also removes the organizer profile, unsold events and the organizer's door scanner staff logins. Accounts with orders or sales are still refused (suspend instead).
- FAQ: event link & QR, logo in QR codes, show password, deleting accounts; live FAQ page updated once when an admin opens the WordPress dashboard (old page in post meta `_tj_faq_before_314`).

## What's new in 3.0.13 — RSVP QR pass by email and text, RSVP by time

- **RSVP pass**: every guest who replies **Yes** gets their own code (TJR-XXXXXXXX). The confirmation email shows the QR code with the RSVP details (event, date and time, place, reply, guests) and attaches it as an image; the page right after replying shows it too.
- **Text confirmation**: guests who gave a phone number get a text with the event, date, time, place, number of guests, their code and a link to their QR code. Sent once when they become a Yes (not again when they only change details). Guests moved in from the waitlist, or changed to Yes by the host with "email the guest", also get the pass by email and text.
- **Door**: the **Ticket Scanner** reads RSVP QR codes and checks the guest in on the guest list ("RSVP guest · +N guests"); a second scan shows Already checked in. Maybe / No / waitlist replies have no pass. New QR route /qr/TJR-….png|svg (WP: tj/v1/qr/TJR-…).
- **RSVP by** now has a time next to the date in Create RSVP / Edit RSVP (no time = end of that day, as before).
- FAQ: four RSVP answers updated; live FAQ page updated once when an admin opens the WordPress dashboard (old page in post meta `_tj_faq_before_313`).

## What's new in 3.0.12 — Dashboard layout styles and RSVP edit fix

- **Fix:** editing an RSVP event that has an "RSVP by" date (for example a private RSVP opened from **Admin → Events → Edit**) failed with "isoToLocalInput is not defined". The same error also stopped organizers from opening **✏️ Edit RSVP**. Both work now.
- Organizers can fully edit their RSVP events: a new **📝 Edit event** button in **📩 RSVP** (next to Results / Edit RSVP / Notify guests) opens the event editor (name, flyer, description, date, place, public / private). **Edit** in My Events works too.
- **🎨 Layout** on the **Organizer Dashboard**: Big buttons, Tiles, Compact or Sidebar. On the **Admin Panel**: Cards, Tiles, Compact or Sidebar (menu on the left on every admin page). Each choice has a small preview and is saved on the person's account (`dashLayout` / `adminLayout`; WP user meta `tj_dash_layout` / `tj_admin_layout`, route PUT /auth/layout). Phones get a stacked version of each.
- FAQ: Organizer Dashboard and RSVP management answers updated; live FAQ page updated once when an admin opens the WordPress dashboard (old page in post meta `_tj_faq_before_312`).

## What's new in 3.0.11 — RSVP flyer look and organizer welcome email

- **RSVP event page flyer**: by default the flyer now **fills the whole flyer area** at the top of the page in its own shape — nothing cut off, no empty bars (a very tall flyer gets a soft blurred copy of itself at the sides on wide screens; on phones it is full width).
- **Flyer look** choices: **Fill the area**, **Whole flyer, wide box**, **Banner**, **Side by side** (flyer left, RSVP form right; flyer on top on phones) and **Hidden**, each with a small preview. Admins set the site default in **Admin Panel → 📩 RSVP**; organizers can pick a look per event in **✏️ Edit RSVP**, the Create RSVP form or the event's 📩 RSVP section (**Site default** follows the admin's choice).
- **Organizer welcome email**: new organizers (sign-up, or an admin making someone an organizer) get one welcome email with a short "How Ticket Junkies works" breakdown (create an event in 3 steps, selling tickets, RSVP, pay-per-view, door check-in, printed tickets & POS, payouts) and buttons to the Organizer Dashboard, + Create Event, FAQ and Contact. Sent only once per person; shows in **Admin → Emails & Texts**.
- **Admin → Settings → Organizer welcome email**: on/off switch, your own subject and message ({name}, {organizer}), **👁 Preview** and **✉️ Send test**.
- FAQ: RSVP host answer updated, two new questions (flyer look, what new organizers get). The live FAQ page is updated once when an admin opens the WordPress dashboard (old page kept in post meta `_tj_faq_before_311`).

## What's new in 3.0.10 — RSVP manager and Admin RSVP settings

- **Admin Panel → 📩 RSVP**: site-wide RSVP settings with on/off switches — RSVP on/off, which answers guests can pick (Maybe / No), guests can change their reply, always ask for a phone number, plus-ones on/off and the most extra guests, defaults for new RSVPs (extra guests, guest limit), close RSVPs N hours before the start, waitlist when full, organizers' own question, automatic reminder (hours before, also by text), organizer updates on/off (also by text) with a daily limit per event, and the plan (free replies per event, Unlimited RSVP price and days, or everything free). The defaults keep the old behaviour. The page also lists every organizer's RSVP events.
- **📩 RSVP** in the organizer menu (header, phone menu and Organizer Dashboard) opens **#/rsvp-manager**: all RSVP events with Yes / Maybe / No / Waitlist totals and **📋 Results**, **✏️ Edit RSVP**, **📣 Notify guests**.
- Event RSVP page: search and filter by answer, CSV export (with waitlist and own question), **✏️** change a guest's reply (optionally email them), **➡ Move in** waitlist guests (they get an email and a text), **✏️ Edit RSVP** (RSVP by, extra guests, guest limit, questions, own question), **📣 Notify guests** (email + text to everyone or one answer group; shows in Admin → Emails & Texts) and **Updates sent to guests**.
- Guests are told automatically (email + text) when the organizer changes the date, time or place (switch in the RSVP settings of each event, on by default).
- FAQ: RSVP answers updated and three new questions (waitlist, managing RSVPs, sending updates). Live FAQ page updated once when an admin opens the WordPress dashboard (old page kept in post meta `_tj_faq_before_310`).

## What's new in 3.0.9 — Emails & Texts trash

- **Admin Panel → Emails & Texts** now has an **✉️ All messages** tab and a **🗑 Trash** tab (with a count).
- Tick one or many emails and texts (or **Select all**) and press **🗑 Move to trash**, or use the 🗑 button on a single row or inside an opened message.
- In **Trash**: **↩ Restore** puts messages back, **✖ Delete forever** removes them for good (with a confirm), and **🗑 Empty trash** clears everything in it. Only messages already in the trash can be deleted forever.
- Deleting only clears the message log; it never cancels tickets, orders or RSVPs. Admins only.

## What's new in 3.0.8 — emails out of junk, manage every event, organizer carousel

- **Emails land in the inbox, not junk.** Every WordPress email (tickets, receipts, organizer and admin emails) now goes out with a bounce address on your own domain, a Message-ID on your domain, a full plain-text copy and no "PHPMailer" tag. Admin Panel → Settings → Email lets you send through **Resend** or **your email account (SMTP)** instead of the web server, and **🔍 Check my email setup** shows your SPF, DKIM, DMARC and server-name status in plain English. Promotional emails carry one-click unsubscribe headers (Gmail and Yahoo rules).
- **Postpone, cancel and delete any event**, including pay-per-view and RSVP events: **📅 Postpone** (new date, or "to be announced", with a message), **⛔ Cancel** and **🗑 Delete** in Admin → Events and the Organizer Dashboard. Ticket holders and RSVP guests are told by email and text; tickets stay valid. Admins can delete an event with sales (orders stay on file).
- **Organizer social media:** Instagram, Facebook, X, TikTok and YouTube on My organizer info, shown on event pages.
- **Organizer carousel:** a looping row of organizer cards on the home page, just above the featured flyer slider. Each card opens the organizer's new page (`#/org/<id>`) with their events. Controls in **Admin → Organizers → 🎠 Organizer carousel**; hide one organizer with its 🎠 button.
- FAQ updated once (backup kept): organizer info, postponing/cancelling/deleting events, the carousel.

## What's new in 3.0.7 — roomier top menu, reCAPTCHA key tester

- **Top menu spacing:** an even gap of 12–14 px between every menu box (no more boxes touching), and the boxes are a little smaller so everything still fits. If a long menu (admins) doesn't fit on one line, it moves to a tidy second row instead of squeezing. The phone menu buttons got more room too.
- **reCAPTCHA: Test these keys.** Admin Panel → Settings → 🤖 Google reCAPTCHA now has **🔍 Test these keys**: it shows the real Google box with the keys you typed, and after you tick it, asks Google whether your secret key matches, with a plain-English answer (wrong secret, keys from different sites, wrong domain, wrong key type, or ✅ your keys work).
- **Why the robot check was hidden on the live site:** it was still using Google's public **test keys**, which only work on test computers, so the site hides the box on a real domain. Add your own reCAPTCHA v2 "I'm not a robot" keys for ticketjunkies.com and it shows straight away.

## What's new in 3.0.6 — coloured top menu, Reports moved, stream starts by itself

- **Reports removed from the top menu.** Admins open it from **Admin Panel → 📈 Reports**; organizers from the **📈 Sales reports** button on their Organizer Dashboard. (An existing Reports link in the WordPress header menu is hidden automatically.)
- **Every top-menu item has its own coloured box:** Organizer Dashboard purple, Ticket Scanner teal, POS gold, Sell Tickets violet, Log In blue, Log Out slate (HOME, Admin Panel, Create Event, My Tickets and Get PPV keep their colours). Hovering an item makes it **pop out and glow** in its own colour. The phone menu uses the same coloured boxes.
- **The pay-per-view stream starts by itself** on the watch page. When the viewer has just tapped (entered their code or pressed Watch) it starts with sound; if they haven't tapped anything yet, the browser only allows it to start muted, and a note shows how to turn the sound on.
- **FAQ page updated:** answers now say **Organizer Dashboard** (not My Events), explain the **Get PPV** button, the **🔴 Watch now** button and that the stream starts by itself; new questions: *Where is my Organizer Dashboard?*, *How do I change my organizer name or logo?* and *Where are my sales reports?* Existing FAQ pages are updated once automatically (the page before is kept as a backup).
- **My organizer info** page now uses the same full-width layout as the other organizer pages.

## What's new in 3.0.5 — organizers list, organizer info & logo, Organizer Dashboard, Get PPV, Watch now

- **Organizer sign-ups now go into Admin → Organizers** straight away, linked to their account (they still show under Users too). Organizer accounts that signed up before are added automatically after the update.
- **Organizers edit their own info:** Organizer Dashboard → **✏️ Edit my organizer info**. They can change their organizer / promoter name (also renamed on their events), upload a **logo**, and add a short description, contact email, phone and website. These show on their event pages.
- **📊 Organizer Dashboard** link in the top menu (replaces "My Events"; same page). The menu still fits on desktop.
- **Get PPV** header button (was "Get Pay Per View"): the PPV word pops out of the box and swaps red/white with the button as it flashes.
- **Watch now:** while a pay-per-view is live, its card on the home page shows **🔴 Watch now** and the event page shows **LIVE NOW · Watch now**, both opening the watch page.
- **Fix:** the **Open the watch page** button in watch-code emails went to the home page on WordPress sites. It now opens the event's watch page.

## What's new in 3.0.4 — Get Pay Per View button, landing pages, RSVP FAQ

- **📺 Get Pay Per View button in the top menu**, flashing red and white (steady red for visitors who turn on "reduce motion"). Organizers and admins go straight to the pay-per-view form; visitors and attendees go to create an organizer account and then land on the form. It also shows in the phone menu, and hides while pay-per-view is switched off and for door staff.
- **Landing pages after log in and log out, per account type.** Admin → Settings → **🔐 Log in & security → 🏁 Landing pages**: choose where Administrators, Organizers, Attendees and Door staff go after logging in and after logging out (Home, Admin Panel, My Events, Create Event, Create a pay-per-view, Reports, Ticket Scanner, POS, My Tickets, Log In page, or any site page / web address). Someone in the middle of buying tickets still returns to their cart after logging in.
- **New FAQ section "RSVP (Yes / Maybe / No replies)"** with 12 questions for guests and hosts, added to your existing FAQ page automatically (after "Creating an event") the first time an admin opens the WordPress dashboard. The page before is kept as a backup (post meta `_tj_faq_before_rsvp`).

## What's new in 3.0.3 — Pay-per-view on the FAQ page

- **New FAQ section "Pay-per-view (watch online)"** with 13 questions: what pay-per-view is, buying a watch code, where to find it, how to watch, one device per code, leaving and coming back, getting a code reset, replays, video problems, refunds, and for organizers how to sell, how to stream with OBS or a phone app, and free codes / resetting / blocking.
- **Added to your existing FAQ page automatically** the first time an admin opens the WordPress dashboard after updating, right after "Assigned seating & seat maps" and in the contents list. Nothing else on the page changes, and the page before is kept as a backup (post meta `_tj_faq_before_ppv`). Works for both Elementor and block FAQ pages.

## What's new in 3.0.2 — Pay-per-view cards glow orange

- **Pay-per-view events stand out.** On the home page (and every event grid) a pay-per-view card has an orange border and a soft orange glow that gently pulses (it stays still for visitors who turn on "reduce motion").
- **Online events show in every area.** The home page lists events near the visitor's city or island; online events and pay-per-views have no address, so they were hidden there. They now show for everyone, wherever they are.

## What's new in 3.0.1 — Pay-per-view ready right away

- **Pay-per-view is now on by default** (in test mode), so **Create → 📺 Pay-per-view** works as soon as the plugin is updated. Before, it stayed "Not available yet" until it was switched on in Settings.
- **Admins can turn it on from the Create page.** If pay-per-view is ever switched off, admins see a **✅ Turn on pay-per-view** button on the card (it keeps every other pay-per-view setting) that opens the pay-per-view form. Organizers still see "Not available yet" while it is off.

## What's new in 3.0.0 — 📺 Pay-per-view

- **Pay-per-view events.** Create → **📺 Pay-per-view**. Set the price per watch code, how many codes are for sale, the most codes in one order and the replay hours (default 48, 0 = no replay). Buyers pay the usual service fee.
- **Admin approval.** An organizer's pay-per-view stays a draft until the admin approves it (Admin → **Pay-per-view** → ✅ Approve, or ❌ Reject with a note that is emailed to the organizer).
- **Stream setup for the streamer.** Each pay-per-view has a **📺 Stream & codes** page with the RTMPS server URL and stream key (plus SRT details) to paste into OBS Studio or a phone app like Larix Broadcaster, step-by-step OBS / phone instructions, a live "your stream is reaching us" check and a **New stream key** button.
- **Watch page.** `#/watch/<event>`: the viewer types their code and watches right on the site. Each code locks to the first device that uses it; refresh and rejoin work on that device, any other device is refused. The page opens 30 minutes before the start and keeps the replay until the replay time ends.
- **Codes control.** Every bought / comp / free code is listed with its device and last-seen time. **Reset device**, **Block / Unblock**, **Make free codes** (for press or sponsors). Watch codes are emailed with a link to the watch page and shown in My Tickets with a **📺 Watch now** button.
- **Absolute admin control.** Admin → **Pay-per-view** lists every pay-per-view (approve, reject, pause / resume viewing, open any stream page, reset or block any code). Admin → Settings → **📺 Pay-per-view**: turn it on/off, test mode or live, approval on/off, default and maximum replay hours, most codes per order, how early the watch page opens, and the Cloudflare Stream connection (Account ID, API token, customer subdomain, signing key for locked player links).
- **Video by Cloudflare Stream.** Ordinary web hosting can't receive a live video feed, so the stream goes to Cloudflare Stream and TicketJunkies controls who can watch with signed (locked) player links. **Test mode** lets you try everything without a Cloudflare account.

## What's new in 2.0.111 — Category title and auto-scroll

- **Title above the category buttons.** Admin → Settings → Event categories → **Title above the buttons** (default "🏷️ Browse by Category"; leave it empty for no title). It shows on the home page and in the Category buttons widget, lined up with the buttons.
- **Category buttons can scroll by themselves.** Turn on **Scroll the buttons automatically** and they become one row that moves along in a smooth loop. Set **Scroll speed** from 1 (slow) to 10 (fast). It pauses while the mouse is on it, after a tap or an arrow click, and for visitors who turned on "reduce motion". Clicking a moving button still picks that category.

## What's new in 2.0.110 — Flyer slideshows, a flyer for each day, "What are you creating?"

- **Several flyers per event.** Organizers can upload up to 10 flyers (pick several at once). With 2 or more, the event page and event cards play them as a slideshow that slides from one flyer to the next every few seconds. On the event page guests can also use the ‹ › arrows, the dots, or swipe on a phone. Each flyer can have a short caption (for example "Day 2 · Saturday"), and organizers can reorder flyers or pick which one is the main flyer (used for sharing, tickets and emails).
- **A flyer for each day.** When an event runs on 2 or more days, the form lists each day with its own **+ Day flyer** button. That flyer shows first on that day's page, followed by the shared flyers; days without one use the shared flyers.
- **"What are you creating?"** Clicking **+ Create Event** now asks first: **🎟️ Event** (concerts, music, parties, art shows…), **📩 RSVP** (its own form for invitations with Yes / Maybe / No replies and no tickets), or **📺 Pay-per-view** (coming in the next update). Visitors who aren't organizers still have to sign up as an organizer first.

## What's new in 2.0.109 — Shuffled venues & cities, ON/OFF switches

- **Venues and Popular cities shuffle on every visit.** The home page (and the Venues / Popular cities widgets) show them in a new random order each time, so every venue and city gets its turn at the top. "Load more" carries on through the same order, so nothing repeats. The shuffle happens in the visitor's browser, so page caching can't freeze one order.
- **ON/OFF switches in the Admin Panel.** Every on/off box is now a switch with ON or OFF written on it: solid green when on, grey when off. Speed & Security, SSL and Cookies switches got the same look, and a dark-mode bug that kept those switches grey even when on is fixed. On phones the switches line up in one column.
- **Install the app on iPhone:** step 1 now says "Open this page in your browser" instead of "Safari".

## What's new in 2.0.108 — Categories now save on every database

- **Fixed:** new or changed categories were not kept on websites whose database can't store emoji (many WordPress sites set up before 2015 use "utf8" tables). The database quietly refused the whole list because of the category icons, so the page still showed the old 8 categories. Categories are now stored as plain text that every database accepts, and the icons still show as emoji.
- The save is now checked: the server reads the list back, and the Event categories card compares it with what you typed. If anything doesn't match you see an error instead of "Saved".
- Categories are saved before any events are moved to a renamed category, so a failed save can never leave events on a name that doesn't exist.

## What's new in 2.0.107 — Category icons and category button controls

- **Fixed:** the Event categories card in Admin → Settings now always works. Before, a problem in any other settings card on that page could leave the category buttons (Add, icons, Save) doing nothing.
- **Saving is clear:** Save shows "Saving…" and then a ✓ or the exact problem right next to the button. Enter in a name also saves. If a host's firewall blocks the save, it is sent again a second way automatically.
- **Icon library:** tap any category's icon to browse about 400 icons in 13 groups, search them (e.g. "concert", "seminar", "gospel"), or paste any emoji.
- **Automatic icons:** new categories get a matching icon from their name (Concerts → 🎤, Seminar → 🧑‍🏫, Conference → 🎙️, Junkanoo → 🥁…).
- **Category buttons on the site:** choose the layout (wrap, one scrolling row with arrows, grid with 2–8 columns and 1–4 on phones, or a stacked list), style (pills, tiles, colour cards, round icons), size, colours, alignment, hover effect (outline, lift, grow, glow, fill, shine, bounce), what a click does (show only those events and stay, or jump down to them), event counts, the "All" button and click-again-to-show-all. A live preview shows every change.

## What's new in 2.0.106 — Event categories setting

- New **🏷️ Event categories** card in **Admin Panel → Settings**: add new categories (up to 40), give each an icon (emoji) and two colours, rename them, change their order and delete unused ones.
- Renaming a category moves all its events to the new name. A category that events still use can't be deleted (the card shows how many events use each one).
- New categories appear straight away in **Create Event**, the category buttons on the home page, the search, the map pins and the event covers.

## What's new in 2.0.105 — RSVP for events

- **📩 RSVP** in Create / Edit Event (step 3): guests reply **Yes**, **Maybe** or **No**. Use it on its own (an event no longer needs ticket types when RSVP is on) or together with tickets.
- **Public or Private:** Public RSVP events are listed on the site and anyone can reply. Private ones are invite only: hidden from the site, and only people with the organizer's invite link can open the form.
- **The RSVP form** asks first and last name, email, Yes / Maybe / No, how many extra guests (with each guest's name), and, as the organizer chooses (Don't ask / Optional / Required): phone number, dietary needs or allergies, accessibility needs and a note to the host. Optional **RSVP by** date.
- Guests get an email confirmation and can change their reply with the same email. Everyone who says **Yes** goes on the event's door **guest list** (with their extra guests), so door staff check them in by name.
- **📩 RSVPs** page for organizers (My Events → 📩 RSVPs): going / maybe / can't make it counts, every reply, copy the RSVP or invite link, export CSV, delete a reply.
- **Free plan:** 20 RSVP replies per event. **Unlimited RSVP:** $30 for 30 days on all the organizer's events, paid through the store checkout (WordPress) — buying again adds 30 more days. Organizers get an email when an event reaches 20 replies.

## What's new in 2.0.104 — Ticket Cart fits phone screens

- The **Ticket Cart** no longer runs off the right edge on phones. Prices, totals, **Remove event**, the **Qty** box and the attendee fields always stay on screen, even on small phones or with larger text turned on.
- On narrow screens the event title gets the full width and **Remove event** moves below it, so long titles no longer get squeezed.

## What's new in 2.0.103 — Assigned seat on each ticket type

- On events with assigned seating, every ticket type in **Create Event → Tickets** has a **🪑 Assigned seat** switch. Leave it on for tickets that pick a seat (e.g. VIP Table); turn it off for **General admission** tickets.
- General admission tickets get no seat. They show as a **General admission area** on the seat map designer and on the buyer's seat map, and buyers see a short "no assigned seat" note.
- One shared count per ticket type: online sales, comps, door (POS) sales and **printed tickets** all come out of the same quantity, so you can't print more General tickets than are left online (and online sales stop when printed ones use the stock up).
- Printed seated tickets now take real seats from the map (best free seats first), so those seats show as taken online too.
- The switch is locked once tickets of that type are sold, so sold seats and general tickets never get mixed up.

## What's new in 2.0.102 — Admin Panel menu sorted A–Z

- The **Admin Panel** menu cards are now in alphabetical order (Cities, Cookie Settings, Coupons … Users, Venues), on WordPress and the stand-alone site. New items will keep that order.

## What's new in 2.0.101 — Seated events on the home page, seating FAQ, event tags

- **Seated events section on the home page**, right under the Ticket Generator (same dark box, seat map picture on the left): tells organizers they can sell rows and sections, tables and booths, skyboxes and special areas, and that guests pick their exact seat. Button: **💺 Create a seated event**. It can be hidden, retitled and moved in **Admin → Settings → Page sections**; WordPress also gets a **TJ Seated Events** Elementor widget. Existing Elementor home pages get it added under the Ticket Generator once (the page before is kept in `_tj_before_seating`).
- **FAQ: Assigned seating & seat maps**: 8 new questions after "Creating an event", plus a link in **On this page**. Added once to the existing FAQ page (the page before is kept in `_tj_faq_before_seating`).
- **Tags on events**: new **Tags** box in Create Event step 1 (type a tag and press Enter or a comma; up to 10 tags, 30 characters each). Tags show on the event page as links, and the event search finds events by their tags.

## What's new in 2.0.100 — Add to Home Screen in the phone menu

- **Add to Home Screen** in the phone menu (WordPress theme mobile menu and the stand-alone site's ☰ menu). Android/Chrome shows the install prompt; iPhone shows the Safari Share → Add to Home Screen steps. Hidden once TicketJunkies is already open from the home screen, and for door-scanner logins.
- App icons (home screen, Android, iPhone) rebuilt sharper from the full-size TicketJunkies ticket logo.

## What's new in 2.0.99 — Seat map designer (draw, magic select, drag, groups) and a looping Expired Events slider

**Seat map designer (Admin → Seating, and step 3 of Create Event).** Seating charts are now drawn on a map:
- **Upload your venue plan** and it sits behind the seats (with a strength slider).
- **🪄 Magic select:** click inside an outlined area of the plan (like "Stage left" or a curved balcony) and it finds the outline and fills it with seats.
- **✏️ Draw a section:** click the corners of any shape (curves, diamonds, odd corners) and the seats fill it.
- **＋ Add a section:** straight rows, curved rows, circle, square, diamond, tables or a number of seats.
- **＋ Group of sections:** e.g. VIP with Front, Middle and Back (rows and seats per row for each), side by side or one behind the other.
- **Drag** sections, the stage, bar, DJ booth, dance floor, entrance, restrooms, food and text labels anywhere. Turn them, resize map items, change seat size, curve, colours.
- **Single seats:** name a seat, give it its own style (chair, lounge, bar stool, wheelchair space) or mark it **not for sale**.
- Rows can have different numbers of seats.
- **Admin → Seating** lists every upcoming event with its seat count and opens the designer.

**Buyers:** the seat picker shows the whole map; tapping a section makes it pop out zoomed in, and they tap their seats. Labels read like "VIP · Front · Row B · Seat 2". Not-for-sale seats can never be bought.

**Expired events slider.** The Expired Events cards on the home page now slide from left to right in an endless loop (they pause when you hover or tap). **Admin → Settings → Expired events slider** sets how many recent expired events go round: 2 to 10.

## What's new in 2.0.98 — In person or Virtual events, assigned seating charts and seat picking

**Create Event: In person or Virtual.** Step 2 now asks whether the event is in person or virtual. Virtual events hide the venue, address, map and weather and take an online link (Zoom, YouTube Live, Teams…). The link is only shown to the organizer, admins and people holding a ticket: on the event page ("Join online") and in My Tickets. Virtual events stay out of the venue/city directory.

**Assigned seating.** Step 3 has a new Seating choice: General admission or Assigned seating. Organizers build the chart from sections (VIP tables, balcony, bar…). Each section has:
- a name and the ticket type that can sit there (or all ticket types);
- a layout: a number of seats, rows × seats per row, or tables × seats per table;
- a seat style (chairs, lounge seats, bar stools, wheelchair spaces) and a table shape (round, square, long banquet);
- optional names for rows (letters, numbers or your own), tables (e.g. Gold, Silver) and single seats (click any seat in the preview).

The total number of seats for sale is shown as you build, and ticket stock never goes above the free seats. Buyers pick their seats on a map (with "Pick the best seats for me"); taken seats are greyed out and the same seat can never be sold twice. Complimentary tickets and POS sales get the best free seats automatically. The seat is printed on PDF tickets, shown in ticket emails, My Tickets, the cart, the attendee list and the scanner. Sold seats can't be removed from the chart, and seating can't be switched off once seats are sold; refunds free the seat again.

## What's new in 2.0.97 — Blog cards that can't break, full-width blog posts, Add to calendar box

**Blog cards that can't break, full-width blog posts, and a clear Add to calendar box**

- **Blog cards fixed for good:** on pages built in Elementor, WordPress's automatic paragraphs were splitting the cards apart (the description, date and Read more dropped under the photo). The cards are now built so WordPress can't split them, and the photo, topic, title, text and date line up in every card.
- **More from each post on the blog page:** every card now shows more of the post (its intro plus the start of the post) and an **In this post** list of the post's sections. The featured post at the top shows up to 5 sections.
- **Blog posts fill the page like the other pages:** each post now opens with a full-width banner (its photo under the blue-to-orange colours, the topic, title, intro, date, read time and number of sections). The post sits next to a side column with **In this post** (jump links), **More from the blog** (with photos) and **Topics**, and older/newer post links at the bottom. On phones the side column moves under the post.
- **Add to calendar is its own box:** on every event page it now sits in its own box under **Share this event**, with the date and four buttons always showing: **Google**, **Apple**, **Outlook** and **Outlook.com**. No extra click to open a menu. It shows on events that haven't ended yet (not on cancelled or finished events).

## What's new in 2.0.96 — Blog page with real photos and cards that line up

**Blog page with real photos and cards that line up**

- **Real photos on the blog:** the six TicketJunkies blog posts now each have their own realistic photo instead of an emoji on a coloured background. Any other post without a featured image gets a general events photo. A featured image you set yourself in WordPress always wins.
- The six posts also get their photo as their **featured image** (shown at the top of the post, and used when the post is shared). This is done once, the first time an admin opens the dashboard after updating. Posts that already have a featured image are left alone.
- **Cards line up:** every card in a row now has its title, description, date and **Read more** at the same height. Long titles stop at 2 lines and descriptions at 3. When the last row isn't full, its cards are centred instead of sitting on the left.
- **Add to calendar:** the Apple Calendar icon is now visible in dark mode and on Windows/Android.

## What's new in 2.0.95 — Checkout robot check, Create Event in steps, FAQ page, banner photos, Register now and Add to calendar

**Checkout robot check, Create Event in steps, a new FAQ page, banner photos, Register now and Add to calendar**

- **reCAPTCHA on the secure checkout page:** the Google "I'm not a robot" box is now on the WooCommerce checkout page itself, just above **Place order** (classic and block checkout). The order is refused until it is ticked. Paid carts no longer ask on the cart page, so buyers tick it once. It uses the keys and the "protect checkout" switch in **TicketJunkies → Settings**.
- **Create Event in 3 steps:** **1 · Event details**, **2 · Date & place**, **3 · Tickets & publish**, with a step bar, **Back** / **Next** buttons and a check that each step is filled in before moving on. When editing an event, every step is open and **Save changes** is always there.
- **FAQ page:** a new FAQ page with questions and answers about every part of the site: buying tickets, secure checkout, your tickets, refunds, selling as an organizer, creating an event, printed tickets, scanning and POS, and your account. Each question is a card in the theme colours (green, blue, orange). It is built once, the first time an admin opens the dashboard after updating. An existing FAQ page is backed up first, then rebuilt (in Elementor on sites that use the Elementor pages).
- **Photos in the page banners:** About Us, Contact Us, Privacy Policy, Terms & Conditions, Refund Policy, Blogs and FAQ each show their own photo behind the blue-to-orange banner.
- **Event page:** a **Register now** card above the tickets for visitors who aren't logged in (free attendee account, then straight back to the event), and an **Add to calendar** button under the share buttons (Google Calendar, Apple Calendar, Outlook and Outlook.com).

## What's new in 2.0.94 — Info pages as wide as the home page

**Info pages as wide as the home page**

- **Blogs, About Us, Privacy Policy, Terms & Conditions, Refund Policy and Contact Us** now spread out to the same width as the home page: 1600 px of content on big screens, 10 px from the edges on smaller screens and phones. They used to be boxed to 940 px in the middle.
- Pages already converted to Elementor are widened automatically once, the first time an admin opens the dashboard after updating. Sections whose width was changed by hand in Elementor are left alone.
- Pages not converted to Elementor yet get the same width, and new conversions are built at the wide size.
- The banner text at the top of each page now spreads across the banner too.

## What's new in 2.0.93 — Admin Bypass, Email & Print on Printed Tickets

**Printed Tickets page: admin-only Bypass pay, Email and Print**

- Under **Your price** on the Printed Tickets page, admins now get an **Admin only · no payment** box with three buttons. Organizers don't see it.
  - **⬇ Bypass pay & download**: creates the tickets right away (marked "Payment waived") and downloads the print file.
  - **✉️ Email tickets**: asks who to send to (the event organizer's email is filled in, up to 5 addresses), creates the tickets and emails the print file as a PDF attachment.
  - **🖨️ Print tickets**: creates the tickets and opens the print window with the print file.
- No minimum order for admins, and no request emails to the organizer or admins.
- If the event already has printed tickets, the **Ticket numbers** pop-up asks whether to continue the numbering or start over. QR codes are always new.
- The new batch shows up under **Your requests** with its ticket numbers, so it can be downloaded again later.
- Admins can now pick any upcoming event on the Printed Tickets page, not only their own.

## What's new in 2.0.92 — Printed ticket numbers & cut lines

**Printed tickets: continue the ticket numbers or start over**

- When an event already has printed tickets and a new batch is created, a **Ticket numbers** pop-up asks the admin how to number it:
  - **Continue the numbering** (recommended): e.g. 50 tickets were printed as No. 0001–0050, so the next 100 become No. 0051–0150.
  - **Start over at No. 0001**: the new batch is numbered from 0001 again.
- The pop-up shows up on **Mark paid**, the green **⬇ Bypass pay & download** button, and **Free batch → Create & download print file**. **Cancel** changes nothing.
- Tickets created automatically (paid online through WooCommerce) continue the numbering by default. The first time the admin downloads them, the pop-up asks once, so they can still choose **Start over**.
- Ticket numbers are locked once a request moves to **Printing**.
- Every ticket always gets its own brand-new QR code. QR codes never repeat, even when the numbering starts over, so each ticket still scans only once at the door.
- Request cards show the ticket numbers, e.g. "🔢 Ticket No. 0051–0150 · continues from earlier batches". The print file footer shows the real ticket numbers on each page.

**Print file: stronger cut lines**

- Solid black cut lines now run from one edge of the page to the other along every row and column, and every ticket has a black border. The old small corner marks and the faint grey outline are gone.

## What's new in 2.0.91 — Bypass pay & green HOME

### 🖨️ Printed Tickets: green "Bypass pay & download" for admins
- **Admin Panel → Printed Tickets → Requests:** every request now has a green button, under every filter (Open, Awaiting payment, Paid, Printing, Ready, Delivered, All).
  - Not paid yet: **⬇ Bypass pay & download** creates the tickets without payment, marks the request **Payment waived**, and downloads the print file (PDF).
  - Already created (paid, waived or free batch): the same green button says **⬇ Download tickets** and downloads the print file straight away. The **Pages…** menu for big files stays.
  - Cancelled requests have no button, because their tickets no longer work at the door.
- **Printed Tickets page → Your requests:** when an admin is logged in, their own requests get the same green button.
- Organizers never see this button. They still pay as before.

### 🏠 Green HOME button
The **HOME** button in the header menu (computers and the ☰ phone menu) is now green, like **My Events**.
On WordPress this is switched once automatically after the update. You can change it any time in **Appearance → Menus → HOME → Look**.

## What's new in 2.0.90 — Ticket Junkies Elementor Widgets

### 🧩 New plugin: Ticket Junkies Elementor Widgets
A separate plugin (`ticketjunkies-elementor-widgets.zip`) that makes the home page designable in Elementor. It adds a **Ticket Junkies** group at the top of the Elementor widget panel:
- **TJ Hero Section**: heading, subtitle, background picture / colours / gradient, overlay, height, padding, corners, alignment, search box and buttons.
- **TJ Event Search**: placeholder, button wording, layout (stacked or side by side), Category / Organizer / Venue / Date filters on or off with your own labels, plus colours, fonts and corners.
- **TJ Weather**: the visitor's area or a fixed place, °F or °C, 0–5 forecast days, place name and sky on or off, 12/24-hour clock, seconds, date and time zone, plus colours and fonts.
- **TJ Category Filters**: choose, reorder and rename the categories, icons, "All" button, shape, spacing, and normal / hover / selected colours.
- **TJ Live Event Map**: height per device, zoom, start place, map style, style buttons and search box on or off, marker colour, size and outline.
- **TJ Event Grid**: columns per device, number of events, events per page with "Show more", order, card layout, which parts of a card show, ticket button wording, picture shape and fit, card background, border, corners, shadow, padding, fonts and colours.

**TicketJunkies → Elementor Widgets → Rebuild the home page with Elementor widgets** replaces the Text Editor full of `[ticketjunkies widget="…"]` shortcodes with named containers:
- **Clock & weather**
- **Hero Section**: a native Heading, Text Editor and Buttons on a container background, plus TJ Event Search
- **Category navigation**
- **Event map & calendar**
- **Event listings**
- **Ticket Generator**
- **More events, venues & cities**

The page looks the same as before. The old page is saved, and **Undo** puts it back.

The widgets use the TicketJunkies event database, search, maps and checkout. Events, prices and tickets are still managed in the Organizer and Admin dashboards. The old shortcodes keep working.

### TicketJunkies plugin 2.0.90
- New optional options behind the widget settings: search filters, labels and layout; chosen categories with icons; weather units and forecast days; fixed weather and map places; map zoom, style and marker colour; grid order, events per page, hidden card parts and button wording.
- A background picture chosen in Elementor on the home page hero replaces the Admin Panel hero carousel and gets a soft tint so the text stays readable.
- Nothing changes on sites that don't use the new widgets. The stand-alone Node site uses the same code and looks the same.

## What's new in 2.0.89 — Native Elementor pages

### 🧱 Your pages are now real Elementor pages (WordPress)
Runs once after the update, the first time an admin opens wp-admin. Nothing is redesigned: the pages look the same, but they are built from normal Elementor parts you can click and edit.
- **About, Contact Us, Terms & Conditions, Privacy Policy, Refund Policy and Blogs** are rebuilt from WordPress blocks and raw HTML into **Elementor containers and widgets**. Every heading is a **Heading** widget, every paragraph and list a **Text Editor** widget, every button a **Button** widget, and the cards are **Grid containers** (4 or 3 across on computers, 2 on tablets, 1 on phones). No HTML or Shortcode widgets are left.
- **Home page:** the "Hosting an event? Become an organizer →" line and the whole **Ticket Generator** section are now native widgets (Heading, Text Editor, Button and two Image widgets). Organizers still see **+ Create an event** instead.
- **Clear names in Elementor's Navigator / Structure:** Hero Section, Our story, For fans → Cards → Card: Find what's on, Call to Action, Ticket Generator → Points, and so on.
- **Header and footer** now come from the Elementor templates **TicketJunkies Header** and **TicketJunkies Footer**, so you can edit them in Elementor. Switch back any time in **Customize → Header** and **Customize → Footer design**.
- **Two new widgets** replace the last shortcodes: **TJ Contact Form** and **TJ Blog Posts**, each with its own content and style controls.
- **Undo:** the original of every page is kept. **TicketJunkies → Start here → Pages built with Elementor → Undo** puts everything back.
- The live parts of the site (events, cart, dashboards, scanner, map, calendar and so on) stay as TicketJunkies widgets with their Elementor controls, because they show live data.

## What's new in 2.0.88 — reCAPTCHA box fix, Elementor audit fixes, Wi-Fi POS printing

### 🤖 Google reCAPTCHA box fixed
- **The "I'm not a robot" box shows at its real size again.** Google's box was being squashed by general page rules (WordPress themes and Elementor stretch every embedded frame to full width with automatic height), and the site also cropped its edges and tinted it. Now it keeps Google's own size (304 × 78), uses Google's light or dark style to match day / night mode, and is scaled down evenly on very small phones instead of being cut off.
- **The red "This reCAPTCHA is for testing purposes only" text:** that comes from Google's public *test keys*, which were still in use. Test keys stop no one, so on a real website the robot check is now hidden until your own keys are added (it keeps working on a test computer). **Admin → Settings → Google reCAPTCHA** shows **Not protecting yet** with three steps to get free keys at google.com/recaptcha (reCAPTCHA v2, "I'm not a robot" Checkbox) for your domain.

### 🧩 Elementor Page Audit cleaned up (WordPress)
Runs once after the update, only fills in what is empty and changes nothing on screen:
- **Heading structure (error):** the app pages (Ticket Cart, My Dashboard, Organizer Dashboard, Admin Panel, Log In, Create Account, Your Tickets, Ticket Scanner, Event) now carry their page title as the page's H1, so search engines see it even before the app loads. It's hidden on screen because the app shows its own title.
- **Images alt text (error):** the footer template's logo now has alt text (your site name).
- **Prefer global colors / fonts:** the home page's brand blue and orange are linked to the kit's **Global Colors**; its big headings use new **Global Fonts** "Hero heading" and "Section heading" with exactly the same font and sizes.
- **Default website kit:** your brand colours and fonts were saved without Elementor noticing the kit had changed. It's now marked as customised.
- **Site identity:** a tagline, the **Site Logo** (the logo you already show) and the **Site Icon** (the TicketJunkies icon) are set, but only where they were empty.
- **Page excerpt / featured image:** every TicketJunkies page and the header / footer templates get a short description and the logo as featured image, if they had none. Pages can now have an **Excerpt** (Page Settings).
- Still listed as *suggestions*: **Ally** accessibility widget/statement and **Cookiez** cookie policy. Those only go away by installing Elementor's own add-on plugins; the site already has its own cookie notice. The header/footer templates keep one "no H1" note on purpose: a header shown on every page must not carry a page title.

### 📶 Wi-Fi printing for the POS
- **POS → Settings → Receipt printer → Set up Wi-Fi printer**, next to USB and Bluetooth.
- **Epson TM receipt printers** (Wi-Fi or network cable): enter the printer's IP address (from its network status sheet) and receipts and tickets print straight away through the printer's built-in ePOS-Print service, with no print window. Printer problems are shown in plain words (cover open, out of paper, can't reach the printer…). On a secure (https) site, open `https://` + the printer's IP once and accept its certificate.
- **Other Wi-Fi / AirPrint receipt printers** (Star, Xprinter, Rongta…): add the printer to the computer or tablet once, then receipts open sized for the paper in the print window, where you pick that printer. Works on **iPhone and iPad** too.
- The Wi-Fi printer is remembered per computer or tablet, like USB and Bluetooth.

## What's new in 2.0.87 — POS receipt printer (USB / Bluetooth), HOME in the header

### 🖨️ Receipt printer for the POS (USB or Bluetooth)
- New section **POS → Settings → Receipt printer**. Connect a thermal receipt printer (58 mm or 80 mm) with **Connect USB printer** or **Connect Bluetooth printer**, then press **Print test receipt**.
- **Only receipt printers are listed.** USB shows receipt-printer makers only (Epson TM, Star, Bixolon, Citizen, Xprinter, Rongta, SNBC and other ESC/POS printers). Regular office, ink and label printers are refused. Bluetooth shows receipt printers only, never every nearby device.
- Once connected, **Print receipt** and **Print tickets** in the POS print straight on the receipt printer, with no print window. Tickets print with their own QR code (which scans once at the door) and the paper is cut after each one.
- Choose **80 mm** or **58 mm** paper and whether to **cut the paper** after each receipt. **Forget printer** removes it.
- The printer is remembered on each computer or tablet, so each till can have its own. If the printer is off or unplugged, the normal print window opens instead.
- Works in **Google Chrome** or **Microsoft Edge** on a computer or Android tablet. iPhone and iPad can't connect printers from a website, so they keep using the normal print window.
- The site now allows its own pages to use USB and Bluetooth (it used to block USB completely).

### 🏠 HOME in the header
- **Browse Events** in the header menu is now **HOME** in an orange box. On WordPress, your existing "TicketJunkies header" menu is updated once (only if that link still said "Browse Events"). You can still rename it or change its look in **Customize → Menus**.

## What's new in 2.0.86 — POS card checkout, more space between header links

### 💳 POS card checkout
- In the **POS**, choose **💳 Card** and press **Complete sale**. A card checkout screen opens where you type the customer's credit or debit card details, then process the payment. Cash and Split / Other work as before.
- **WordPress:** the card is charged through your WooCommerce payment method, the same payment company as online checkout. The POS sends you to the store's secure **Pay for order** page for the sale total. When the payment is approved, it comes straight back to the POS with **Print receipt** and **Print tickets** ready. The tickets are issued and the stock goes down only once the card is paid.
- Each POS card sale shows in **WooCommerce → Orders** (marked completed), with a note linking it to the POS sale number. WooCommerce doesn't send its own receipt email for these; the POS prints the receipt and emails the tickets as before.
- **Card declined?** Back on the POS you'll see **The card was declined**, with **Back to card checkout** (try another card) or **Cancel**, which puts the cart back so you can take another payment.
- **Stand-alone site:** the card form opens right in the POS (name on card, card number, expiry, CVC). The number and expiry are formatted as you type, and the card type is shown. It uses the same demo payment as the online checkout, so no real charge is made.
- Receipts show the card type (and the last 4 digits on the stand-alone site).

### 🧭 More space between the header links
- On computers, the header menu links have more room between them. On smaller laptop windows they still tighten up and then wrap onto a second row, so they always stay across the top.

## What's new in 2.0.85 — No cookie button left behind

### 🍪 No cookie button left behind
- Once a visitor clicks **Accept** or **Decline** on the cookie notice, it disappears completely. The small **🍪 Cookie settings** button no longer stays at the bottom of the page under the footer.
- This applies to sites that already had the button switched on too.
- If you ever want the button back, switch on **Admin Panel → Settings → Cookies → "Keep a small 🍪 Cookie settings button on the page after visitors accept or decline"**.
- Works on both the WordPress site and the stand-alone site.

## What's new in 2.0.84 — Header menu in Customize, advanced header & footer, home page fully in Elementor

### 🧭 Edit the header menu in Customize
- The header links are now a normal WordPress menu called **TicketJunkies header**. It is created for you with the same links as before, so nothing looks different until you change it.
- Edit it in **Appearance → Customize → Menus → TicketJunkies header** (with live preview) or **Appearance → Menus**: add, remove, rename and reorder links, add pages, or drag a link under another one to make a dropdown.
- Each link has two new settings: **Show to** (Everyone, Logged-out visitors, Attendees, Organizers & admins, Admins only, …) and **Look** (plain link, orange button, green / blue / white box).
- Special links: `#tj-who` shows the person's name and role, `#tj-logout` is the Log Out button.
- The phone ☰ menu lists the same links, including the ones inside dropdowns.

### 🎛️ Advanced header settings
- New section **Appearance → Customize → TicketJunkies Theme → Header**: layout on computers (logo left / menu in the middle / logo on top), stay at the top while scrolling, full width, height, logo size for computers and phones, link size, weight and CAPITAL LETTERS, colours for day and night (background, links, pointed-at link, line underneath, orange / green / blue buttons), soft shadow, and the cart button, day/night switch and name on or off.
- **Header → My Elementor template**: design the whole header in Elementor. A starter template **TicketJunkies Header** is added to **Templates → Saved Templates**, built with the new **TJ Site Header** widget (logo, menu, cart, day/night switch and ☰, with its own Style settings).

### 🦶 Advanced footer settings
- **Customize → TicketJunkies Theme → Footer → Design**: colours for day and night (background, text and links, small text, pointed-at link, line above), space above and below, logo size, text size, full width and phone alignment.
- **Footer design → My Elementor template**: build the footer in Elementor with any widgets. A starter template **TicketJunkies Footer** (logo, footer menu, copyright) is added to Saved Templates.

### 🧱 The whole home page in Elementor
- The sections the events grid used to add by itself (Ticket Generator, flyer slider, expired events, venues, popular cities) are now **separate Elementor widgets** on the home page. Your home page is converted once, automatically (a copy of the old layout is kept), so every section can be moved, removed, edited and styled in Elementor.
- New **TJ Ticket Generator** widget: every word, point (add / remove / reorder), the button text and link, the note, both ticket pictures, the badge, and all colours, fonts, corners and spacing.
- The events grid has a new **Ticket Generator underneath** switch.
- Admin → Settings → Page sections still works for show / hide, order and wording.

## What's new in 2.0.83 — Menu across the top on desktop

### 🖥️ Menu across the top on desktop again
- On desktop browsers the header links (**Browse Events**, **My Events**, **📷 Ticket Scanner**, **🧾 POS**, **+ Create Event**, **📈 Reports**, **🎟️ My Tickets**, **Log Out**, and **⚙ Admin Panel** for admins) always show **across the top**. They no longer fold into the ☰ menu on laptops and desktops.
- When there are a lot of links (organizers and admins), they first tighten up a little to fit on one row. On narrower laptop windows they wrap onto a second row under the logo, still across the top.
- Phones and tablets (1000 px wide and under) keep the **☰ menu**, exactly as before.
- Works on both the WordPress site and the stand-alone site.

## What's new in 2.0.82 — TicketJunkies POS

### 🧾 TicketJunkies POS: sell tickets and products in person
A web-based point of sale that runs right on TicketJunkies. It works on a laptop, tablet or phone at the door, the bar or the merch table.

**Who sees it:** a new **🧾 POS** link in the header (and in the ☰ menu) shows only for **organizers** and **admins** once they log in. Attendees, door-scanner staff and visitors never see it, and the POS refuses them.

**🛒 Sell**
- Big tap-to-add tiles for your event's **ticket types** (with how many are left) and your **products** (with stock).
- Pick the event at the top, filter by category (Drinks, Food, Merch…) or search.
- **Barcode / SKU scanning:** scan with a USB or Bluetooth scanner, or type a code and press Enter.
- Change quantities, remove lines, and add a **custom item or amount** (parking, coat check…).
- **Discount** on the whole sale (% or $). **Tax** (VAT or your own name and rate) is added automatically.
- Optional **customer** name, email and phone. With an email, the tickets are also emailed to the customer.
- **⏸ Hold** a sale and **📂 bring it back** later, so you can serve the next person in line.
- **Payments:** 💵 **Cash** (quick-cash buttons and the change due), 💳 **Card** (run it on your own terminal), or 🔀 **Split** across cash, card and **other** (rename it, e.g. "Mobile money").
- Shortcuts: **F2** search, **F9** cash, **F10** card. On phones and tablets a floating **Pay** bar jumps to the cart.

**🎟️ Real tickets, printed on the spot**
- Every ticket sold at the POS is a real TicketJunkies ticket with its **own QR code that scans once** in the Ticket Scanner. Ticket counts update straight away, so online and door sales can't oversell.
- **🎟️ Print tickets** on an **80 mm receipt printer** (one ticket per slip) or on **Letter paper** (2 across, with cut lines).
- **🧾 Print receipt** (80 mm) with your business name, header, items, discount, tax, payment and change.

**📊 Sales**
- Today, Yesterday, Last 7 days, This month or your own dates.
- Totals by **cash / card / other**, tickets and products sold, tax collected, discounts and refunds, plus **🏆 Best sellers**.
- Every sale with **reprint receipt**, **reprint tickets** and **↩ Refund**. A refund cancels its tickets, puts them back on sale and can put products back in stock. Sales with a ticket already scanned at the door can't be refunded.
- **⬇ CSV** export and a printable **🖨️ End-of-day report** (Z report) to count the cash drawer.

**📦 Products**
- Name, price, category, **SKU**, **barcode**, tile colour, taxable or not, on sale or off.
- Optional **stock tracking** with a **low-stock warning**, plus **± Stock** to add deliveries or set a shelf count.

**⚙️ Settings**
- Business name, receipt header and footer, tax name and rate, whether tax applies to tickets, and names for card and other payments.

Each organizer has their own products, settings and sales. Admins can sell tickets for any event and see every POS sale.

## What's new in 2.0.81 — Crop marks on printed tickets

### ✂️ Crop marks on every printed-ticket PDF
- Every printed-ticket PDF now has **black crop marks** at the corners of every ticket. This includes the print file, the **📄 Pages…** downloads, free batches and the proofs.
- Each mark lines up exactly with a ticket edge. Line up your ruler or cutter on two marks and cut, and every ticket comes out clean and the same size.
- On the outside of the page the marks are long, in the margin. Between tickets they fill the small gap, which gets cut away.
- A part-filled last page gets full marks too.
- The dotted line between the ticket and its stub is still the **tear line**, not a cut line.
- The footer of each page now says **"Cut on the black crop marks"**.

### 🖨️ Printed Tickets page matches the rest of the site
- **Printed Tickets** (`#/print`) now uses the same page style as **Payouts**, **Settings** and the other organizer pages:
  - a **← My Events** back link (**← Admin · Printed Tickets** for admins)
  - the same large rounded cards with shadow, bigger section headings and roomier spacing
  - the **Live preview** sits in a matching card instead of the light striped box
  - **Prices** fills the full width when you have no requests yet, with the price steps side by side
- Logged-out visitors see the same page header and one full-width **How it works** card.
- Works in light and dark mode and on phones. Nothing about ordering changed.

## What's new in 2.0.80 — Ticket Generator

### 🎟️ Ticket Generator on the home page
- A new **Ticket Generator** section sits right under **Upcoming Events**. It tells every visitor, whether promoter, attendee or just browsing, that they can order **real, physical printed tickets designed their way**:
  - 🎨 **Designed your way**: your flyer, colours and logo, or the drag-and-drop Designer
  - 🔳 **A unique QR code on every ticket**
  - 🛡️ **Security protected**: each code scans once, so copies and fakes get caught at the door
  - 📱 **Scan with the TicketJunkies Ticket Scanner** from any phone
- It shows two sample TicketJunkies tickets ("Really Great Concert" and "Music Fest") and an **🖨️ Order printed tickets** button.
- **How the button works:**
  - **Visitors who aren't logged in** see the 3 steps (create a free organizer account → add your event → design and order) with **Create a free organizer account** and **Log in**.
  - After signing up, they go straight to **Create event**. After saving the event, they come straight back to order printed tickets for it, with that event already picked.
  - **Organizers with no upcoming events** get a **Create an event** link that brings them back the same way. Logging in from the printed tickets page now returns there too.
- The title, text and button wording can be changed, hidden or moved in **Admin → Settings → Page sections** (also in the Elementor page-sections widget on WordPress).

## What's new in 2.0.79 — Full flyers in Expired Events

### ⏮️ Expired Events show the full flyer
- Each expired event on the home page now shows its **whole flyer**, never cropped, in its own shape (tall, square or wide), across the full width of the card. The date, title, who presented it, venue, category and description sit underneath.
- Still **2 columns, 2 rows at a time** on a computer, with **Show more expired events** for more. Tablets and phones show 1 column.
- Very tall flyers are limited to 720px high on a computer, shown whole and centred on a dark backing.

## What's new in 2.0.78 — Expired Events layout, Upcoming Events style switch

### ⏮️ Expired Events: new 2-column layout
- On the home page, **Expired Events** now shows in **2 columns** of wide cards: the flyer on the left, then the date, title, who presented it, venue, category and description on the right. That makes it look clearly different from Upcoming Events.
- It shows **2 rows (4 events)** at a time. **Show more expired events** adds 2 more rows.
- Tablets show 1 column of wide cards. Phones show the flyer on top again so it stays easy to read.

### 🎨 Style switch for Upcoming Events
- A **Style** switch now sits on the right side of the **Upcoming Events** heading, with three choices:
  - **Grid**: the usual cards (default).
  - **Large**: bigger flyers, 2 per row on a computer.
  - **List**: one event per row, with the flyer on the left and the details, countdown and **Get tickets** on the right.
- The site remembers each visitor's choice in their browser. On phones the switch shows just the icons, and List view leaves out the countdown to stay compact.
- WordPress: the switch is also on the **Upcoming Events** (events grid) block used by the home page. A fixed column count set on the block still applies to Grid view.

## What's new in 2.0.77 — Payouts page layout

### 💸 Payouts page matches the other organizer pages
- **Request a payout** (organizer → Payouts) now uses the same layout as **Coupon codes**, **Email your guests** and the other organizer pages: a **← My Events** link, a title with an icon and a short intro, then full-width cards with centered headings.
- **New payout request** card: the form, with first and last name side by side and a centered **Send payout request** button.
- **Your payout requests** card: your past requests and their status, or a short note when there aren't any yet.
- Works the same on phones. Nothing changed in how payout requests are sent or reviewed.

## What's new in 2.0.76 — Assign organizer button

### 👥 Assign organizer, right from the events list
- Every event in **Admin Panel → Events** has a new **👥 Assign organizer** button. On your own **My Events** page, your events have it too (administrators only).
- It opens a small window that shows who has the event now. Pick the new organizer account from the list and click **Assign**.
- The event moves to that organizer straight away (all dates move together for a recurring event). It shows on their **My Events**, and they manage it, its sales and check-in from then on. Both organizers get an email.
- The **Organizer** column updates right away, and the event leaves your list when you move it from My Events.

## What's new in 2.0.75 — Organizer assignment fix, Bahamas time

### 👥 Events now show on the new organizer's My Events
- **The problem:** changing the **Organizer** on an event only changed the name shown on it. The event stayed in the account that created it, so it didn't show on the new organizer's **My Events**.
- **The fix:** when an administrator saves an event (new or edited), it moves to the account of its **main (first) organizer**. It then shows on that organizer's **My Events**, and they can edit it, see sales and check guests in.
- The account is found from the organizer's **Linked account** in **Admin Panel → Organizers**. If there isn't one, it uses the account with the same email, then an organizer account with the same organization name.
- After saving, a message says "The event now shows on [organizer]'s My Events". The new organizer gets the "An event was assigned to you" email, and the old one gets "An event was moved".
- An organizer adding a co-organizer to their own event does **not** give the event away. Only admin saves move events.
- Already-affected events: open the event as an administrator and click **Save**, and it moves to the right organizer.

### 🕐 WordPress uses Bahamas time
- The plugin sets **Settings → General → Timezone** to **Nassau** (America/Nassau, Eastern Time with daylight saving) once, when it updates. Event times, emails, PDFs, reports and the admin all follow Bahamas time. You can still change it later in Settings → General.

### 🛠️ Fix (stand-alone site)
- Bundled demo events with a flyer from the site's own flyers folder can be edited and saved again (before: "Image URL is not valid").

## What's new in 2.0.74 — Ticket Designer, layers, print by pages

### 🎨 Ticket Designer with layers (Printed Tickets → 3. Design → 🎨 Designer)
- A new **🎨 Designer** button next to **Simple** gives you full control of the ticket. Drag anything to move it, and drag a corner handle to resize it (hold Shift to keep the shape).
- **+ Text**, **+ Photo** (upload any JPG or PNG), **+ Box** (any colour, see-through slider) and **+ Logo**. **Insert field…** adds details that fill in for each ticket: event, date, time, venue, location, ticket type, price, seat/table and ticket number.
- For each layer, choose the size, bold, italic, ALL CAPS, alignment and colour, or type exact X / Y / W / H. Buttons: **Centre**, **Middle**, **Front**, **Forward**, **Back**, **Bottom**, **Duplicate** and **Delete**.
- **Layers** panel: drag to reorder or use ▲ ▼, 👁 hides a layer and 🔒 locks it. **Undo**, **Redo** and **Start over**; arrow keys nudge (Shift = 5 points); Ctrl+Z / Ctrl+D also work.
- The Designer starts from the standard layout, so every item is already a layer you can move. The colours and graphic from Simple mode stay as the background.
- **The print file matches the design.** The live preview, proof and print file all use the same positions (in points on the real ticket). The stub with the QR code stays fixed so every ticket still scans.
- Works in organizer requests and in the admin **🎁 Free batch**. Requests made with it show a **🎨 Designer** label.

### 📄 Print file in batches of pages (admin)
- Paid requests with more than one page get a **📄 Pages…** menu next to **⬇ Print file (PDF)**. Download any range (for example pages 2 to 3), or use the quick buttons (pages 1–10, 11–20 …) on big orders.
- Each part keeps the real ticket numbers, and the footer says which tickets it holds (for example "tickets 11-20 of 75").

### ⬇ Download without payment (admin)
- Requests still **Awaiting payment** have a new **⬇ Download without payment** button. It creates the tickets (each with its own QR code), marks the request **Payment waived**, and downloads the print file in one click.
- The organizer gets the usual "approved, now in line for printing" email, without "we received your payment". Cancelling still puts the tickets back on sale.

### 💲 Price steps
- Under **Admin Panel → Printed Tickets → Prices & delivery → Price per ticket**, set any number of steps with any **From** count and any price. Use **+ Add a price step** or ✕ to remove one. Admins now also see an **✏️ Edit prices** link on the Printed Tickets page.

## What's new in 2.0.73 — Free batches of printed tickets (admin)

### 🎁 Free batch (Admin Panel → Printed Tickets)
- A new **🎁 Free batch** button lets admins make printed tickets for **any event, from any organizer, at no charge**.
- It opens the same form organizers use: choose the event, how many of each ticket type, the price printed on each ticket, numbering (tables or seats) and the full design (graphic, colour themes, colours, promotion name, what shows on the ticket), with the live preview and proof.
- There's no payment and no smallest order. Click **Create & download print file**: the tickets are created right away (each with its own QR code that scans once at the door) and the print file downloads.
- The batch is listed under **Requests** with a **🎁 Free batch** label, so you can download the print file again, move it along (Printing → Ready → Delivered) or cancel it (cancelling puts the tickets back on sale).
- Free tickets count against each ticket type's quantity. Organizers don't see free batches in their requests and get no emails about them.

### 🛠️ Fix
- The **Price on the ticket** an organizer types is now sent with their printed tickets request (before, it only changed the preview).

## What's new in 2.0.72 — Printed tickets: no more cut-off text

### 🎟️ Long text fits on printed tickets
- The location and the extra line used to be cut off with "..." when they were long. They now go onto a second line instead.
- When a ticket has a lot of text (long event name, long location and a long extra line), the text gets a little smaller so everything fits above the ticket type, price, ticket number and logo. Short text stays full size.
- Works the same in the live preview, the proof and the print file.

## What's new in 2.0.71 — Set the price printed on tickets

### 💲 Price on the ticket (Printed Tickets → New request → 2. How many of each ticket)
- Every ticket type now has a **Price on the ticket** box. Type the price you want printed (for example $40 on paper while the online price stays $45). Leave it empty to use the online price, or type **0** to print **FREE**.
- The live preview, the proof and the print file all use that price, and the printed tickets keep it on the attendee list.
- Your requests list, the Admin Panel and the emails show the price for each ticket type (for example "30 × General Admission @ $40.00").
- Online ticket prices don't change.

## What's new in 2.0.70 — More colours, ticket number and logo on printed tickets

### 🎨 More colours (Printed Tickets → New request → 3. Design)
- **Colour themes:** 12 ready-made looks (Night, Gold VIP, Junkanoo, Royal, Red Carpet, Party Pink, Purple, Neon, Island Green, Sunset, Ocean, Clean White). One click sets every colour.
- **Colours:** tap a part of the ticket (ticket, text, highlight, stub, stub text), then pick one of 32 colours, or **🎨 Any colour** for an exact shade.

### 🎟️ Ticket number and TicketJunkies logo
- The ticket type and price moved up. Under them, on the right, each ticket now shows **TICKET NO. 0001**, with the **TicketJunkies logo** under that.
- Both are on the live preview, the proof and the print file, and can be switched off under **Show on the ticket**.

## What's new in 2.0.69 — Printed Tickets and private events

### 🖨️ Printed Tickets (organizers)
Organizers can order real paper tickets for their events, and TicketJunkies prints them. Open **Printed Tickets** from the organizer dashboard, or use the **🖨️ Printed tickets** button on an event.

- Choose how many of each ticket type you need (for example 50 General Admission, 50 VIP and 10 Table). Any ticket type can be **numbered** (for example "Table 1–10" or "Seat 101–150").
- Design the tickets: upload a **background graphic** (it covers the left part only), pick the ticket, text, highlight, stub and stub-text colours, add a **promotion name** and an extra line, and choose what shows (event name, date and time, location, ticket type, table or seat, price).
- A **live preview** updates as you type, and **Download proof (PDF)** gives a full sample page with sample codes marked PROOF.
- Pick **Pickup (free)** or **Delivery** (fee set by TicketJunkies), and see the price before you send.
- **WordPress:** **Continue to payment** takes the organizer to the WooCommerce checkout. When the order is Processing or Completed, the request is marked paid and its tickets are created. **Stand-alone site:** TicketJunkies marks the request as paid.
- Organizers get an email at every step (paid, printing, ready, delivered, cancelled).

### 🎟️ The print file
- Letter paper, **10 tickets per page (2 columns × 5 rows)**.
- The left part shows the event information over your graphic; the right **stub** has the ticket's own **QR code**, ticket code and number, divided by a dashed **tear line**.
- Every printed ticket is a real ticket: its QR code **scans once** in the normal Ticket Scanner, and printed tickets count against each ticket type's quantity.
- Only the admin can download the real print file. Organizers only see proofs.

### 🛠️ Admin Panel → Printed Tickets
- **Requests:** filter by status, move a request along (Paid → Printing → Ready → Delivered), add a note, download the proof and the **print file**, or cancel (cancelling a paid request puts its tickets back on sale; it's blocked once any of its tickets was scanned).
- **Prices & delivery:** per-ticket price steps so bigger orders cost less per ticket (default 50+ $0.80, 100+ $0.70, 150+ $0.60, 250+ $0.50), setup fee, smallest and biggest order, pickup place, delivery fee and note, and printing time.

### 🔒 Private events
- Events can be set to **Private — not listed online (printed tickets only)**. Private events don't appear anywhere public (lists, search, maps, sitemap, share pages) and can't be bought online, but the organizer can still order printed tickets for them and scan them at the door.

## What's new in 2.0.68 — Ticket Designs, flyers on tickets and Staff Badges

### 🎫 Ticket Designs (Admin Panel)
**Admin Panel → Ticket Designs** lets you pick how the tickets customers get look — in their ticket email and in the printable PDF.

- Four designs: **Classic** (today's look), **Flyer** (the event flyer as a big banner on top), **Night** (dark with green accents) and **Minimal** (clean white).
- Each design has a live preview made from the same code that builds the real email, and a **Download sample PDF** button.
- Every new ticket email, resent ticket and PDF ticket uses the design you save.

### 🖼️ Event flyer on tickets
- A **Show the event flyer on tickets** switch (on by default) puts the event's flyer on the tickets sent to customers and in the PDF.
- The flyer is never stretched. Events without a flyer simply show the ticket.
- On WordPress, flyers that aren't JPEG photos are turned into a JPEG copy once for the PDF (kept in `uploads/tj-ticket-flyers`).

### 🪪 Staff Badges (organizers)
Organizers get a **Staff Badges** page — open it from the **🪪 Staff Badges** button next to **Door Scanner Staff** on the Ticket Scanner, or from the organizer dashboard.

- Make a badge for each worker: **name**, **role** (Security, Door, Bar, Promoter, Crew, Manager, VIP Host, Medic, Photographer, DJ — or type your own), an uploaded **staff photo**, which **event** it works at (one event or all your events), one of **4 badge styles** (Classic, Bold, Night, Minimal), an **accent colour**, and whether to show your organizer name.
- A live preview at real size updates as you type.
- **Print** one badge, the ones you tick, or all of them. Badges print at real ID-card size (54 × 86 mm), 9 per Letter page, with light cut lines.
- Every badge has its own **QR code**. Scan it in the normal **Ticket Scanner** (camera or typed code): the first scan shows the worker's photo, name and role and marks the badge as used. **Any later scan is refused as "Badge already used"**, and a badge made for one event is refused at other events.
- Door Scanner staff can scan badges but can't see, make or delete them. Badge scans never change ticket check-in numbers.
- The badge list shows which badges have been used, when, at which event and by whom.

## What's new in 2.0.67 — Cookie Settings panel

**Admin Panel → Cookie Settings** is now a full settings panel with tabs and a live preview that stays in view (switch it between **Notice** and **Choose**). On WordPress it's also in the dashboard menu: **TicketJunkies → Cookie Settings ↗**.

- **General:** show or hide the notice, a close (×) button (hides it for this visit only), dim the page until visitors answer, wait a few seconds before showing it, how many days to remember the answer, pages where the notice never shows (the Ticket Scanner is hidden by default), the small 🍪 button (text and which corner), and **Ask everyone again**.
- **Text & buttons:** heading, message, policy link, the text on every button (including **Save my choices**), show or hide **Decline** and **Choose cookies**, and an option to make **Decline** look the same as **Accept** (expected by GDPR).
- **Categories:** turn **Functional**, **Analytics** and **Marketing** on or off, rename them, change what each one means for visitors, and choose whether each switch starts on. Essential can be renamed too.
- **Tracking scripts:** add your **Google Analytics 4 ID** and **Meta (Facebook) Pixel ID**, or paste any other tracking code into the Functional, Analytics or Marketing box. It only runs after the visitor allows that category. **Google Consent Mode v2** tells Google tags what the visitor allowed. (On WordPress, pasting code needs an account that may add scripts.)
- **Cookie list:** list each cookie with its category, how long it's kept and what it does. Visitors see it under **See cookies** in each category. One-click rows for Google Analytics and Meta Pixel cookies.
- **Look:** where it shows, colour scheme, text size, Accept button colour, your own background and text colours, and corner roundness.
- **Consent stats:** how many visitors accepted all, chose, or declined over the last 7 and 30 days, how many allowed each category, and a 30-day chart. Only counts are kept (no names, emails or IP addresses). You can switch counting off or clear the counts.

## What's new in 2.0.66 — Cookie notice

- A cookie notice now shows on every page of the site (any WordPress theme) until the visitor answers. Visitors can **Accept all**, **Decline**, or **Choose cookies** (switches for Analytics and Marketing; Essential is always on). The answer is remembered.
- New **Admin Panel → Cookie Notice** page with a live preview:
  - Switch the notice on or off.
  - Change the heading, message, policy link (WordPress uses your Privacy Policy page when the address is empty) and the text on every button.
  - Show or hide the **Decline** and **Choose cookies** buttons, and edit the switch labels.
  - **Where it shows:** bar at the bottom, bar at the top, box bottom left, box bottom right, or a pop-up in the middle. **Colours:** dark, light or TicketJunkies blue, plus your own Accept button colour.
  - How many days the answer is remembered (1–730), and an optional small 🍪 **Cookie settings** button so visitors can change their mind.
  - **Ask everyone again** shows the notice to every visitor again (for example after you change your privacy policy). **Restore defaults** puts the original text back.
- For developers: the answer is in the cookie `tj_cookie_consent`, in `window.TJ_CONSENT`, and in the `tj:cookie-consent` event.

## What's new in 2.0.65 — Undo a check-in, with a reason

- In the **Ticket Scanner**, organizers now see an **Undo** button next to every ticket that is checked in (**Guest list & check-ins** → **Checked in**). Scanning a ticket that was already checked in also shows an **↩ Undo check-in** button.
- Undoing asks for a **Reason** (required). Tap a quick reason (Scanned by mistake, Wrong ticket scanned, Guest left and will come back, Guest was turned away) or type your own.
- The ticket goes back to **Not checked in** and can be scanned again. The row shows who undid it, when, and the reason.
- The **Attendee page** has the same **↩ Undo** button and shows the reason too.
- **Door Scanner Staff** cannot undo check-ins and never see the reasons; only the event organizer (and admins) can.

## What's new in 2.0.64 — Wider scanner pages

- The **Ticket Scanner** now uses the full page width like the other pages. Events show as a grid of cards (one column on phones).
- While scanning on a computer or tablet, the camera and check-in box sit on the left and the **Guest list & check-ins** on the right. Phones keep the same order as before.
- The **Door Scanner Staff** button on the scanner is now a big green button (full width on phones).
- The **Door Scanner Staff** page also uses the full width, with your door scanners shown side by side.

## What's new in 2.0.63 — Door Scanner staff accounts

- New **Door Scanner Staff** page for organizers (Organizer Dashboard → **Door Scanner Staff**, or the **👥 Door scanner staff** button on the scanner).
- **Invite by email**: enter the person's email (and name if you like), then choose what they can scan: **One event**, **Selected events** (tick them) or **All my events** (including events created later).
- The email has a **Create my scanner account** link (works for 7 days, once). The person picks their name, a **username** and a **password** (at least the site's minimum length, with a letter and a number).
- New **Door Scanner** account type. It can log in with the username or the email, and can only open the **Ticket Scanner** for that organizer's allowed events. Every other page, menu, the cart, WordPress admin and the admin toolbar are blocked (server-side too, not just hidden).
- Door scanners see guest names, emails and ticket codes for check-in, never phone numbers, prices, sales or orders. They can check in tickets and guest-list names, but can't add or remove guest-list names.
- **Active / Inactive** switch for each door scanner: turning it off logs them out straight away and stops them logging in, until you turn it back on. You can also **Change events**, **Resend invite** or **Remove** (deletes the account).
- The log-in page now says **Email or username**.

## What's new in 2.0.62 — SSL & HTTPS and SEO in the Admin Panel

**🔒 SSL & HTTPS** (Admin Panel → SSL & HTTPS)
- **Check now** reads your SSL certificate: who issued it, the expiry date and days left, whether browsers trust it, and whether it covers both www and non-www. It also checks that http:// goes to https://, and lists any insecure (http://) images or scripts on the home page.
- **Force HTTPS**: every http:// address is sent to the same page on https:// (301). It only switches on once the Site Address starts with https://, so you can't lock yourself out. Works behind Cloudflare and other proxies without redirect loops.
- **Remember https (HSTS)**: off, 6 months or 1 year, with optional subdomains and preload.
- **Upgrade insecure items**: browsers load http:// images and scripts over https. On WordPress it also fixes old http:// links to your own domain, sets secure log-in cookies, and adds safety headers (no framing by other sites, no file-type tricks).
- The certificate itself still comes from your web host (free Let's Encrypt / AutoSSL in most control panels).

**🔎 SEO** (Admin Panel → SEO)
- Site name, title separator, home page title and description, and a default share image (upload or Media Library), with a live Google preview and character counters.
- Templates for every event's search title and description ({event}, {date}, {venue}, {city}, {price}, {category}, {organizer}, {description}, {site}, {sep}). Each event can have its own title and description, or be hidden from Google.
- Google event results (schema.org Event with date, venue, organizer and prices), plus site name and logo for Google.
- Events sitemap (WordPress: /tj-sitemap.xml, listed in robots.txt and in Yoast / Rank Math sitemaps; stand-alone site: /sitemap.xml). Past events can be kept or dropped.
- Cart, checkout, dashboards, log in and sign up pages are kept out of Google.
- Google Search Console and Bing verification codes (paste the code or the whole tag), and a **Let Google and Bing show my site** switch.
- An event list shows how each event looks in Google, with tips (no flyer, short description, missing address, text too long).
- Works next to Yoast, Rank Math, All in One SEO and SEOPress: they keep normal pages and posts, and TicketJunkies handles the event pages.

## What's new in 2.0.61 — Back to top button

- A round green **Back to top** button (TicketJunkies green, dark arrow) in the bottom-right corner of every page.
- It appears once a visitor scrolls down, and scrolls smoothly back up when tapped (instantly for visitors who turn off animations).
- On phones it moves up above the orange **Share** button on event pages and above the app's bottom tabs. It hides while the mobile menu or a pop-up is open.
- WordPress: added by the theme, so it shows on every page (TicketJunkies pages, blog posts, normal pages). Stand-alone site and other WordPress themes: added by the TicketJunkies app. It never shows twice.

## What's new in 2.0.60 — Mobile menu (theme)

**Appearance → Menus**: two new menu locations, separate from the desktop header menu:
- **Mobile menu**: what phone and tablet visitors see when they tap ☰.
- **Mobile menu (logged-in visitors)** (optional): shown instead to people who are logged in.
- Give a menu item the CSS class `tjt-cta` to show it as a button. Sub-menus open with a small arrow.

**Appearance → Customize → TicketJunkies Theme → Mobile menu**:
- **Menu style**: slide-in panel from the right (default) or left, full screen, drop-down under the header, or **Classic** (the old TicketJunkies menu).
- **Menu links**: the Mobile menu, the same menu as the desktop header, or none.
- **TicketJunkies account links** (Log in, Sign up, My Tickets, My Events, Admin Panel, Log out): above your links, below them, or hidden. They always match who is logged in.
- Logo at the top, day / night / auto switch and social media icons: each on or off.
- **Menu button text** next to ☰ (e.g. "Menu"), **text size**, **background**, **text** and **highlight** colours, and the **screen width** where the mobile menu takes over (1000 px = phones and tablets).

Works with the TicketJunkies app header (plugin on) and the theme's own header. Closes with ✕, the shaded area, Escape or after tapping a link. The plugin has no changes apart from its version number.

## What's new in 2.0.59 — Venue next to the organizer

- Single event page: a **Venue** card now sits beside the **Organizer** card, in the same style. On phones it sits under the organizer.
- It shows the venue photo (saved venues) or a 📍 badge, the venue name (links to the venue page when it is a saved venue), a short description, the address, the phone number and a **🗺️ Get directions** button (Google Maps).
- It follows the **Organizers** section switch in Admin → Settings → Page sections.

## What's new in 2.0.58 — Choose one or several products

- Create / Edit event → each ticket type's **🛍️ Products sold with this ticket** box has a new setting, **Buyers can choose**:
  - **Multiple products** (default, as before): any mix, several of each.
  - **Only one product**: the buyer picks one of the products (or "No thanks") and its option, such as the size.
- Buyers see **Choose one to add to your ticket** with round buttons. Picking a different product replaces the first one.
- Checked on the server too: a ticket set to "Only one product" can't be bought with more than one product.
- Existing events keep "Multiple products".

## What's new in 2.0.57 — Square calendar dates on phones

- Home page calendar, Month view on phones: the date boxes are now square, like on desktop (before they were tall rectangles).
- Each box shows the date, the weather icon and the high temperature. Event days, today and public holidays keep their colours.
- The chance of rain is still shown in the Week and Day views on phones, and in the Month view on bigger screens.

## What's new in 2.0.56 — Products with tickets

Organizers can sell products together with a ticket, for example a T-shirt or a hat with a concert seat.

**Organizers (Create / Edit event → each ticket type)**
- New box **🛍️ Products sold with this ticket**: up to 10 products per ticket type, each with a name, a price and optional choices (for example Choice name "Size" with choices "S, M, L, XL").
- Buyers can only add a product together with the ticket it belongs to. Products have no service fee, and coupons stay on tickets only.
- The attendees page shows **🛍️ Product sales** and a **Products to hand out** list: totals per product and choice, and who bought what (name, email, phone, order number).
- The sale emails to the organizer and admin list the products.

**Buyers**
- After picking a ticket, an **Add to your ticket** box lists its products. Pick how many, then choose a size or option for each one. Go to Cart stays locked until every option is chosen.
- The cart, checkout, order summary, ticket email and My Tickets dashboard list each product with its choice and price. Products can be removed in the cart.

**WordPress / WooCommerce**
- Each product gets its own hidden WooCommerce product, so it shows as its own line at the Secure Checkout, with its choice (for example "Size: M") and its ticket. It is paid together with the tickets, and the products are added to the order when WooCommerce confirms the payment.

## What's new in 2.0.55 — Speed & Security

New Admin Panel card **🛡️ Speed & Security**. Everything is on by default and each part can be switched off.

**Speed**
- Pages no longer wait for one request after another: site settings, the logged-in account, events, the calendar, the slider, venues and cities are sent inside the page. The home page went from 12 data requests to 1 (on the test store, content appeared in 1.3 seconds instead of 6.9).
- Short data cache (1 to 5 minutes) for visitors who aren't logged in; it empties as soon as events, orders or settings change.
- Pages start loading when a visitor points at or touches a link, so they open almost instantly on click.
- Shop scripts only load on cart, checkout and account pages; jQuery Migrate is skipped; faster connections to fonts and maps; the weather is fetched once per page instead of up to four times.
- Fixed: on the live site Elementor's "block ready" signal could draw TicketJunkies blocks twice.
- The status panel shows whether the LiteSpeed page cache is on (the biggest speed boost; turn on in LiteSpeed Cache → Cache).

**Security**
- Blocks 60+ AI scrapers (GPTBot, ClaudeBot, Meta AI, ByteDance, Common Crawl…) and AI assistants/agents (ChatGPT-User, Claude-User, Perplexity…), adds them to robots.txt, removes Elementor's "Agent Ready" robots.txt section, its llms.txt / openapi.json / markdown files and AI-agent links. Google, Bing and social link previews still work.
- Blocks hacking tools (WPScan, sqlmap, Nikto, Nuclei…) and a firewall blocks addresses that try SQL injection, script injection, reading server files, or probing for backups and secrets.
- wp-login.php: lockout after too many wrong tries, and one message for wrong name or password.
- Server files locked via .htaccess (wp-config.php, readme.html, backups, logs, xmlrpc.php, scripts in uploads). The site checks itself after writing the rules and takes them out again if the server doesn't accept them.
- XML-RPC fully off, the dashboard theme/plugin file editor off, the PHP version header removed.
- A list of blocked visitors (why, what, when, masked address) for the last 7 days.
- Admins are never blocked.

## What's new in 2.0.54 — Bigger calendar text

- Everything in the home page **Calendar of Events** is much larger: the month title, the Day / Week / Month tabs, the weekday names, the dates (now in bigger circles), the weather (temperature and chance of rain, about 22 px on computers), the event names (now on up to 2 lines instead of 1), the holidays and the legend. Days are taller to fit.
- **Week** and **Day** views got the same treatment: bigger weather, event times, names and venues.
- On phones the dates, weather and tabs are bigger too; the weather icon sits above the temperature so everything fits in each day.

## What's new in 2.0.53 — Today's box filled in, bigger weather

- **Today on the calendar:** the whole box for today is now filled in: black with white writing when the site is in light mode, white with black writing when it is in dark mode (Month and Week views). Event names and holidays inside it keep their own colours so they stay readable.
- **Bigger weather:** the temperature and chance of rain on each day are now much larger and bolder (about 17 px on computers, 18 px in Week view and 12 to 13 px on phones), and Day view shows a larger forecast line with a big weather icon. Days are a little taller to fit.

## What's new in 2.0.52 — Calendar weather and today colours

- **Today on the calendar** now stands out in black when the site is in light mode and in white when it is in dark mode (the day's number, its border and the Today dot in the legend), in Month and Week views, even on days with events.
- **Weather on the calendar:** each day shows its forecast: a weather icon, the high temperature and the chance of rain (💧 %). Days with a 40% chance of rain or more show the percentage in blue. Week view also shows the low temperature, and Day view shows a full line (for example: Cloudy · High 85°F · Low 73°F · 💧 2% chance of rain). Forecasts cover about the next 16 days; days further ahead show no weather. It uses the same place as the weather bar (the visitor's area, or the site's home town).
- The selected calendar tab, the selected map view and the map's Search button keep white text in light mode on WordPress.

## What's new in 2.0.51 — Calendar views, map views and map search

- **Calendar of Events:** new **Day**, **Week** and **Month** tabs. Week shows the 7 days with each event's time, name and venue (tap a day's name to open that day). Day shows each event with its flyer, time, place, price and Get tickets button. The arrows move by a day, a week or a month, **Today** jumps back, and the visitor's choice of tab is remembered on their device. On phones the week is shown as a list of days.
- **Calendar date fix:** the calendar now takes today's date from the visitor's own phone or computer. Before, it used the server's clock, so in the evening (when it is already the next day in UTC, or when the WordPress time zone is not set to Nassau) it could open on the next month, for example December on November 30.
- **Events map:** new **Road**, **Satellite**, **Hybrid** (satellite with street names) and **Terrain** buttons on the map; the visitor's choice is remembered. Works with Google Maps (when a key is set) and with the free OpenStreetMap / Esri maps.
- **Map search:** a search box with a **Search** button on the map. It finds events by name, venue, organizer, category or town and shows only those pins. If no event matches, it looks for the place (for example Freeport or Exuma, The Bahamas first) and moves the map there. The ✕ button clears the search.

## What's new in 2.0.50 — Hero carousel

- The orange and blue box around the home page search can now play background images. Add them in the new **🖼️ Hero carousel** card in the Admin Panel. On WordPress, pick or upload them from the **Media Library**; on the stand-alone site, upload them from your computer. Up to 20 images; move them up or down, remove them, and choose which part of each photo to keep in view (centre, top or bottom).
- Effects: Fade, Slide (left), Slide up, Ken Burns (slow zoom), Zoom, Blur, Cut (no animation) or Mix (a different effect each time).
- Timing: seconds each image shows (2 to 30) and how long the change takes (0.3 to 3 seconds). In order or shuffled. Optional dots, pause on mouse over, and an on/off switch.
- A tint (brand orange and blue, dark, or none, with a strength slider) keeps the heading and search readable. A live preview shows your changes before you save.
- With no images (or switched off), the box keeps its orange and blue colours. Visitors who ask their device for less motion get a simple fade.
- WordPress: works with the Elementor home page box and the TicketJunkies Hero widget (which has a new **Background images** switch). The theme no longer restyles the Media Library window.

## What's new in 2.0.49 — Admin Panel menu and Forms editor

- The Admin Panel menu is now 2 columns of cards (icon, name and a short line about each page). Cards lift and get an orange glow on hover; the page you are on has a blue outline.
- New **📝 Forms** menu: edit the Payout request, Contact organizer and New organizer forms (and the Contact Us page form on WordPress). Change the title, intro and button text; rename fields, add placeholder and help text, make fields required or optional, hide them, set full or half width (2 per row) and reorder them; add your own fields (short text, paragraph, email, phone, number, date, dropdown, tick box) and section headings. Live preview, Save and Reset to default.
- Fields the site needs (marked 🔒) always stay shown and required. Answers to added fields show in the Admin Panel (Payouts, Organizers), in the emails, and in WordPress → Contact messages.

## What's new in 2.0.48 — Contact organizer

- Blue **Contact organizer** button on every organizer card on published event pages. It opens a form (#/contact-organizer/<event>) with name, email, phone (optional) and message.
- The message is emailed to that organizer with Reply-To set to the visitor, so the organizer just replies. Organizers without a saved email get it at the event owner's account email. Messages show in Admin Panel → Emails & Texts.
- Spam protection: hidden bot trap and at most 5 messages per visitor every 15 minutes.

## What's new in 2.0.47 — payout requests and organizer profiles

- **Request a payout** (Organizer Dashboard → 💸 Request a payout, #/payouts): first name, last name and email (required), a government ID file (PDF, JPG, PNG, WEBP or HEIC, up to 5MB, required), payout amount (required) and a description. Organizers see their past requests and their status.
- **Admin Panel → 💸 Payouts**: every request with a View ID link and a Pending / Paid / Declined status. Admins get an email for each new request. ID files are private: WordPress keeps them in wp-content/uploads/tj-private/ (web access blocked, random names) and the stand-alone site in data/payout-ids/; only admins can open them.
- **Create new organizer** in the create event form: first name, last name, phone, email, logo and description, all required. Typing a name that isn't saved yet opens this form.
- **Organizers section** on single event pages (after About This Event): a small card per organizer with logo, name, short description, email and phone. Can be hidden, renamed or moved in Admin → Settings → Page sections. Admins can add a logo and description to existing organizers in Admin → Organizers → Edit.

## What's new in 2.0.46 — Refund Policy page

- New **Refund Policy** page, filled in automatically (WordPress). It uses your existing refund page (including WooCommerce's sample "Refund and Returns Policy" page, which is renamed Refund Policy and published at /refund-policy/). Pages with your own text are never overwritten; use TicketJunkies → Start here → **Put the TicketJunkies text on the Refund Policy page only** to replace it.
- Covers: asking for a refund at least 48 hours before the event starts, no refunds once an event has started or passed (including no-shows), cancelled events (full refund including the service fee), postponed events (14 days to ask), bad weather (rain or shine, storm cancellations, hurricane/tropical storm warnings and curfews), what to include in a refund request (order number, name and email, event, number of tickets, reason), how refunds are paid (5 to 10 business days) and chargebacks.
- The Refunds card on the Contact Us page links to the Refund Policy (on newly filled Contact pages).

## What's new in 2.0.45 — organizer welcome email

- New organizers now get a short welcome email when they sign up: "Welcome to TicketJunkies — thanks for signing up to sell tickets".
- It thanks them, says in one line what TicketJunkies is, gives 4 quick steps to sell tickets (create the event, add ticket types and prices, publish and share, scan at the door) and explains pricing: they set their price and the buyer pays the service fee on top (shows your current fee from Admin → Settings, with a $25 example).
- Ends with a **Create your first event** button and a "Welcome aboard, The TicketJunkies Team" sign-off. Attendees still get their usual welcome email.

## What's new in 2.0.44 — similar events

- New **Similar Events** section at the very bottom of every single event page, with the line "You might also want to check out these events" (or "this event" when there is only one).
- Up to 4 upcoming events, picked by the same category first, then the same venue, organizer, city and nearby dates (one card per event series; the event itself and its other dates are left out). Hidden when there is nothing else to suggest and on drafts.
- Very minimal cards: small square flyer, date, name and venue · city; 4 across on a computer, 2 on tablets, 1 on phones.
- Can be hidden or renamed in Admin → Settings → Page sections (Event page) and in the TJ Event Details & Tickets Elementor widget's own Sections list.

## What's new in 2.0.43 — separate event and ticket clocks

- **Admin → Settings → Countdown clock** now has two pickers: **🎪 Event clocks** (event page, event cards on the home page, calendar) and **🎟️ Ticket clocks** (ticket types' "On sale in" / "Sales end in" and the countdown on each order in My Tickets). Each has its own look (Classic, Midnight, Flip, Light, Neon) and its own **Show seconds** switch.
- Until a ticket look is saved, ticket clocks keep using the event look, so nothing changes after updating.

## What's new in 2.0.42 — venue pictures

- Every venue in the **Venues** section now has a picture. Real Nassau places get real photos (Arawak Cay, Rawson Square, the harbour for Captain's Deck); the made-up demo venues get a fitting one (Club Velocity: a laser-lit dance floor; The Grand Theatre: a red-curtain stage; Innovation Hub: a coworking space; Paradise Beach Grounds: a beach club). All are free-licence Wikimedia Commons photos, credited on the venue page.
- The photos are added once, only to venues that have no photo; a photo you upload is never replaced, and a removed one is not put back.
- Any other venue without a photo shows a concert-stage picture instead of the empty 📍 box (cards and venue page).
- Admin → Venues → Edit has a **Photo credit** box (cleared automatically when you upload your own photo).

## What's new in 2.0.41 — venues restyle & popular cities

- **Venues** section: a cleaner card (photo, name, city, upcoming events), **3 side by side** (2 on tablets, 1 on phones). Hovering a card makes it pop out with a thin red outline. Shows 3 at first with a **Load more venues** button.
- New **🏙️ Popular Cities** section right under Venues: small photo tiles (6 across on a computer, 2 on phones) with the city, country / region and how many upcoming events it has, plus **Load more cities**. Comes with 12 cities: Bahamas, New York City, Los Angeles, Miami, Las Vegas, Atlanta, Houston, Chicago, Orlando, Washington, D.C., Toronto and Kingston (free-licence Wikimedia Commons photos, credited on each city page).
- Each city opens its own page (`#/city/<slug>`, on the Event page in WordPress) with a banner, details, upcoming events and past events there. Admins get an **✏️ Edit city** button.
- **Admin → 🏙️ Cities**: add, edit, hide or delete cities, change the picture, details, photo credit and order, and the *other names* (neighbourhoods, islands) that put events under a city, e.g. Bahamas covers Nassau, Freeport, Paradise Island and more.
- Also in Admin → Settings → Page sections, the TJ Events Grid widget (*Popular cities underneath*), the new **TJ Popular Cities** Elementor widget and `[ticketjunkies widget="cities"]`. A saved page layout gets new sections in their right place (not at the end).

## What's new in 2.0.40 — complimentary tickets button

- On the event page, private ticket types (comps, guest list, staff…) that the organizer and admins see now have a green **🎁 Send complimentary tickets** button that always stays on one line (it used to be a link that wrapped onto two lines). It opens the event's attendees page where complimentary tickets are sent.

## What's new in 2.0.39 — venue hover & edit button

- Venue cards in the **Venues** section get a thin red glow around them when the mouse is over them (also when reached with the keyboard).
- Admins see an **✏️ Edit venue** button on every venue page. It opens Admin → Venues with that venue's edit form already open (`#/admin/venues?edit=<id>`). Visitors don't see it.

## What's new in 2.0.38 — venues

- **Admin → Venues** now holds full venue profiles: main photo / banner, up to 8 more photos, address with a map pin you can place (or **Find address on map**), description, capacity, phone, email, website and Instagram / Facebook / X / TikTok / YouTube (handle or link). Private notes stay admin-only. **Show this venue on the website** controls whether it is public.
- Every public venue gets its own page (`#/venue/<id>`, on the Event page in WordPress): banner, about, photos, map with directions, contact & social buttons, upcoming events and past events there.
- Events link to their venue: the venue name on the event page opens the venue page. Events are matched to saved venues by venue name, as before; the venue list shows how many events each venue has (click to see them in Admin → Events).
- **Venues** section under Expired Events on the home page (8 at a time, Show more). It is in Admin → Settings → Page sections (show / hide, title, order), in the TJ Events Grid widget (*Venues underneath*), as the **TJ Venues** Elementor widget and as `[ticketjunkies widget="venues"]`.

## What's new in 2.0.37 — page sections you control

- **Admin → Settings → 🧱 Page sections**: for the home page and the event page, tick a section to show / hide it, change its title (and the text / button of the big search box and the "Sell tickets here" band) and move it with ▲ ▼. **Back to the original layout** undoes it all.
- Home sections: clock & weather bar, big search box, category buttons, events map, calendar, upcoming events, flyer slider, expired events, "Sell tickets here" band. Event page sections: weather, About this event, venue map (any order), flyer slider (on / off).
- WordPress home page built from separate TJ Elementor widgets: once saved, the settings also hide, retitle and reorder those blocks (never inside the Elementor editor). The expired events and slider under the events grid now move on their own.
- Elementor: **TJ Complete Homepage** and **TJ Event Details & Tickets** have a *Sections* list (drag to reorder, show / hide, titles) when *Use the settings from Admin → Settings* is off. New widgets **TJ Expired Events** and **TJ "Sell Tickets Here" Band**; TJ Events Grid has an *Expired events title*. Map / grid / calendar headings left empty follow the settings.
- Shortcodes: `[ticketjunkies widget="past" title="Expired Events"]`, `[ticketjunkies widget="promo" title="…" text="…" button="…"]`.
- Titles now start with capitals by default: Expired Events, Upcoming Events, Calendar of Events, Live Events on the Map, Featured Events, About This Event, Venue & Directions.

## What's new in 2.0.36 — event page views

- Every single event page now shows how many times it has been viewed ("👁️ 1,234 views"), next to *Presented by … · category* under the event name. Everyone can see it.
- Counted once per browser every 12 hours (refreshing doesn't add views). Not counted: the event's organizer, admins, and search-engine / link-preview robots. Drafts show no count.
- WordPress keeps the count in its own database row (option `tj_views_<event id>`) so a visit never re-saves the event.

## What's new in 2.0.35 — Expired events & slider fit

- **Expired events** section on the home page, under the flyer slider: every event that already ended, most recent first, with its flyer, date, venue, category, **who presented it** and the event description (**Read more** opens the full text). No ticket sales or prices. Shows 6 at a time with **Show more expired events**. Hidden when there are none.
  - Turn it off under one events list with the **Expired events underneath** switch in the TJ Events Grid Elementor widget, or `[ticketjunkies widget="grid" past="no"]`.
- **Flyer slider fit & size** (Admin → Settings → 🎞️ Flyer slider):
  - **How the flyers fit**: *Auto fit* (new default: full width, height follows the flyer, nothing cut off, no coloured sides), *Fill* (fills the slider edge to edge, top/bottom may be trimmed) or *Whole flyer in the middle* (the old look with blurred sides).
  - **Slider width** 50–100% of the page and **Slider height** 250–900 px (for Fill / Whole).
  - Shortcode options: `fit="auto|fill|whole"`, `height="400"`, `width="80"`.

## What's new in 2.0.34 — 10-minute cart timer

- Tickets are held in the cart for **10 minutes** from the moment the first ticket is added. A countdown ("Your tickets are held for 9:59") shows on the cart page, the stand-alone checkout and the WooCommerce **Secure Checkout** page; it turns red in the last minute.
- When the time runs out, all tickets are removed from the cart (and from the store cart), and the buyer sees **Time's up** with a link to pick tickets again. Adding more tickets doesn't restart the timer.
- The server also refuses **Place order** after the time is up, so an old checkout tab can't be used.
- Fixed: links to the Ticket Cart, Coupons and Email campaigns pages created by the plugin's PHP code pointed to the home page.

## What's new in 2.0.33 — clean event links

- Every event now has its own clean address made from its title, e.g. **/event/dj-payne-birthday-celebration/** instead of /event/#/event/evt_168d4689b4794d91. The address bar, the **Share** button and copied links all use it.
- The name is fixed once the event is published, so shared links keep working even if the title is changed later. Events with the same name get -2, -3 … at the end.
- Link previews on Facebook, WhatsApp, X and iMessage show the event's title, date, venue, price and flyer for the clean link.
- Old links (/event/#/event/evt_…, /e/evt_…, QR codes) keep working and open the clean address.
- Works on the WordPress plugin (needs "pretty" permalinks, any setting except Plain) and the stand-alone site.

## What's new in 2.0.32 — buyers stay on the thank-you page

- The thank-you page was loading, but the payment plugin's own receipt code on the same page (PlugNPay) sent the browser straight on to another page; pressing Back showed the thank-you page.
- For ticket orders, the payment plugin's receipt code still runs (so it can confirm the payment), but any redirect it adds is removed: redirect scripts, meta refresh tags, auto-submitting forms to other sites, a Refresh header and PlugNPay scripts queued for that page.
- The buyer now stays on the thank-you page until the 60-second countdown (or **Go to my account now**) takes them to their account.

## What's new in 2.0.31 — always reach the thank-you page

- Some payment plugins (such as PlugNPay) send the buyer back to their own receipt, the home page or the account instead of WooCommerce's order-received page, so the 2.0.30 thank-you page was skipped.
- Now the ticket order placed in the buyer's visit is remembered. As soon as it's paid, the next page the buyer opens on the site takes them to the thank-you page (once). Coming straight back from PlugNPay goes there right away.
- If the payment plugin finishes on another page of this site, the buyer is sent to the thank-you page instead. External payment pages (where the card is entered) are never changed.
- Unpaid or abandoned orders never redirect anyone.

## What's new in 2.0.30 — thank-you page after purchase

- After a successful ticket purchase, the WooCommerce order-received page now shows a **Thank you** box with the buyer's first name.
- **Keep your tickets safe** notice: don't share tickets or post screenshots, each QR code scans only once, only show it at the door.
- **Download tickets (PDF)** button for each event in the order.
- **60-second countdown** with a progress bar, then the buyer is taken to their account (**My Dashboard → tickets**). Buttons: **Go to my account now** and **Stay on this page**.
- If the payment is still being confirmed, it says the tickets will be emailed; if the payment failed, it says so and keeps their cart so they can try again. WooCommerce's order details stay underneath as the receipt.

## What's new in 2.0.29 — checkout code email fix

- The checkout verification email now uses your From address (tickets@ticketjunkies.com) as its bounce address instead of the hosting server's name, so it passes SPF for ticketjunkies.com and is much less likely to land in spam or be rejected.
- It also includes a plain-text copy of the code for mail apps that prefer it.

## What's new in 2.0.28 — verification code before payment

- **Secure Checkout "Verify it's you" step**: the card section and **Place order** stay hidden until the customer presses **Continue to payment**, gets a **6-digit code** by email (or text message, if Twilio texts are connected) and types it in.
- The server also refuses any order whose billing email wasn't verified in that visit, so the step can't be skipped. Each purchase needs a fresh code.
- Codes work for 10 minutes, allow 5 wrong tries, can be resent after 30 seconds, and are limited to 5 per visitor and 15 per internet address per hour. Codes are never saved in the message log.
- Settings: **WooCommerce → Settings → Advanced → Checkout verification code (TicketJunkies)**: turn it on or off, and choose *Customer chooses email or text*, *Email only* or *Text message*.
- Works with the classic checkout (the `[woocommerce_checkout]` shortcode). Free orders that don't need payment skip it.

## What's new in 2.0.27 — flyer slider under the events

- The **flyer slider now shows underneath the events list** on the home page (the `[ticketjunkies widget="grid"]` shortcode and the **TJ Events Grid** Elementor widget), on WordPress and the stand-alone site.
- It follows **Admin → Settings → 🎞️ Flyer slider**: switching the slider off there hides it, and it hides itself when there are no flyers to show.
- To hide it under one particular events list: switch off **Flyer slider underneath** in the TJ Events Grid widget, or use `[ticketjunkies widget="grid" slider="no"]`.
- If a page already has a `[tj_flyer_slider]` slider, a second one isn't added.

## What's new in 2.0.26 — flyer slider shortcode

- **`[tj_flyer_slider]`**: paste it into any page, post, Shortcode block or widget area to show the flyer slider there. It uses the settings from **Admin → Settings → 🎞️ Flyer slider**, which now has a **Copy shortcode** button.
- **Options per slider** (anything left out uses the Admin settings):
  `[tj_flyer_slider source="all" seconds="6" limit="8" title="Don't miss these" play="yes" arrows="yes" dots="yes" info="yes" autoplay="yes"]`
  - `source`: `featured` or `all`
  - `seconds`: 2 to 30 seconds per flyer
  - `limit`: 1 to 30 flyers
  - `title`: the title above it (`title=""` for none)
  - `play` / `arrows` / `dots` / `info` / `autoplay`: `yes` or `no`
- **Elementor:** a **TJ Flyer Slider** widget in the TicketJunkies group. It uses the Admin settings by default, or switch that off to set its own options.

## What's new in 2.0.25 — flyer slider on event pages

- **Flyer slider at the bottom of every event page:** a slideshow of event flyers, each with the event name, date, venue and a **Get tickets** button. Tap a flyer to open that event. Only upcoming, published events with a flyer are shown, soonest first, and never the event you're already looking at. It pauses while the mouse is over it and can be swiped on phones.
- **Featured events:** in **Admin → Events**, each event has a **☆ Feature** button (**★ Featured** when on), plus a **★ Featured** filter. Featured flyers are the ones in the slider. Only admins can feature events, and editing an event keeps it featured.
- **Admin → Settings → 🎞️ Flyer slider** controls:
  - show it or not
  - **featured events only** or **all upcoming events**
  - the title above it
  - **time on screen** for each flyer (2 to 30 seconds)
  - most flyers to show
  - play automatically
  - show the **play / pause button**, the ‹ › arrows and the dots
  - show the event name, date and Get tickets on each flyer
  
  A **live preview** under the settings updates as you change things.

## What's new in 2.0.24 — blog + social media icons

- **The TicketJunkies Blog** on your **Blogs** page: a branded header, topic buttons (**Guides**, **For organizers**, **Things to do**), the newest post as a big featured card, then a grid of post cards with cover, topic, excerpt, date and reading time. Pages of 9 posts.
- **Six starter posts**, published once:
  - How to buy tickets on TicketJunkies in under a minute
  - Your ticket is on your phone: how QR tickets work at the door
  - Sell tickets to your event: a step-by-step guide for organizers
  - 10 ways to sell out your next event
  - Coupon codes: how to reward your biggest fans
  - How to plan the perfect night out in Nassau
- Write new posts in **Posts → Add New** and they appear on the blog automatically. Add a **featured image** for a photo cover; otherwise the post gets a colourful cover with its emoji (custom field `tj_emoji`). Each post ends with **Browse events / Sell tickets** buttons and **Back to the blog**.
- **Social media icons in the footer:** a **Follow us** title with round Facebook, Instagram, X and TikTok icons, centred above the footer menu. Add your links in **Customize → TicketJunkies Theme → Footer**: a full link or just your @username. Each icon shows once its link is filled in. You can also change or remove the title.

## What's new in 2.0.23 — About, Contact, Terms & Privacy pages

- **About Us, Contact Us, Terms & Conditions and Privacy Policy** pages now have full TicketJunkies text, written from how the site actually works: buying and selling tickets, QR tickets, the Door Scanner, refunds, coupon codes, organizer rules, the information we collect and who it's shared with. Bahamian law applies.
- The text is filled in automatically, **only on pages that are empty**, the first time an admin opens the dashboard after updating. Pages with your own text are never replaced. Edit the text like any page (**Pages → All Pages**). **TicketJunkies → Start here** has a button to put the text back.
- **Working contact form** on Contact Us (shortcode `[tj_contact]`): name, email, mobile (optional), topic, order number (for ticket and refund questions) and message.
  - Each message is **saved in WordPress** under **TicketJunkies → Contact messages** (with a count of new ones), so nothing is lost even if email isn't working.
  - It's **emailed to you**: the TicketJunkies admin email, or the site admins. Just hit Reply to answer the customer.
  - The customer gets a copy confirming we received it.
  - Spam protection: a hidden trap field, a speed check, and at most 5 messages an hour per visitor.
- Works in day and night mode, on phones and with Elementor Canvas pages.

## What's new in 2.0.22 — footer back on every page

- **Fixed:** after 2.0.21 the footer, with its footer menu, disappeared from pages built with Elementor's **Canvas** template, such as the **home page** and the **Organizer Dashboard**. It now shows on every page again, with the sections, menu and copyright you set in **Customize → TicketJunkies Theme → Footer**.

## What's new in 2.0.21 — a footer you can edit

- **Fixed:** a footer menu set in **Appearance → Customize → Menus** (or **Appearance → Menus**) didn't show on the site, and neither did the Customizer footer text. With the TicketJunkies plugin on, the plugin's fixed footer was shown instead. The theme's footer is now always the one shown, so your changes take effect when you click **Publish**.
- **New: Customize → TicketJunkies Theme → Footer.** The footer has three sections, **Left**, **Centre** and **Right**. Each one can show the **Logo**, the **Footer menu**, the **Copyright**, **My own text** (links allowed) or **Nothing**. Default: logo · menu · copyright, the same as before. On phones the sections stack in the middle. Changes show live in the preview.
- **Copyright text:** type your own, with **{year}** for the current year (e.g. "© {year} Ticket Junkies · Nassau, Bahamas").
- **The footer links are now a real menu:** **Browse events**, **Sell tickets** and **Create account** were added to your footer menu (after your own items) the first time an admin opens the dashboard after updating. Rename, reorder or remove any of them in **Menus**. If you had no footer menu, one called "Footer menu" is made for you.
- Same dark look as before. If you pick a light **Footer background** under **Colours**, the footer text turns dark so it stays readable.

## What's new in 2.0.20 — original organizer header is back

- The **Organizer Dashboard ▾** drop-down menu from 2.0.19 has been removed. Organizers see the original header links again: **My Events**, **📷 Ticket Scanner**, **+ Create Event** and **📈 Reports**.
- Everything else stays, including **Coupon codes** (2.0.18). Organizers reach **Coupon codes** and **Email your guests** from the tiles on **My Events**.

## What's new in 2.0.19 — Organizer Dashboard menu

- When an **organizer** logs in, the header now shows one green **📋 Organizer Dashboard ▾** menu instead of separate links. It opens a list of every organizer page: **My Events**, **Create Event**, **Ticket Scanner**, **Sales Reports**, **Email Your Guests** and **Coupon Codes**, each with a short description.
- The page you're on is highlighted, and the menu closes when you pick a page, click elsewhere or press Esc.
- On phones and tablets the same pages are listed right inside the ☰ menu under **Organizer Dashboard**.
- Admins and attendees keep the same header as before.

## What's new in 2.0.18 — coupon codes

- **Organizers** get a new **🏷️ Coupon codes** page (a tile on **My Events**, plus a **🏷️ Coupons** button on each event). **Admins** get **Admin → 🏷️ Coupons**.
- **One code or a batch:** type your own code (e.g. SUMMER10) or get a random one, or make **2 to 500 codes at once** with an optional start (e.g. VIP → VIP-7KQ2M9A).
- **% off or $ off each ticket**, how many times each code can be used, an optional expiry date and a note for yourself.
- **Share** any code (or a whole batch) with the share sheet: **Share via…**, WhatsApp, X, Telegram, text message, email or **Copy message**. Batches also have **Copy all codes** and **Download CSV**.
- **Turn off / turn on / delete** a code or a whole batch, and see how many times each code has been used.
- **Safe by design:** an organizer only sees and manages their own coupons, and their codes only work on **their own event's tickets** (never other events or other store products). Only admins can make a code for **all events**.
- **WordPress:** every code is a real WooCommerce coupon, so buyers type it in the **Have a coupon?** box at checkout. Turn coupons on in **WooCommerce → Settings → General → Enable the use of coupon codes**.
- The discount comes off the ticket price (the service fee stays) and is saved on the ticket order, so organizer sales and reports show what was really paid.
- **Stand-alone site:** a **Have a coupon?** box on the checkout page.

## What's new in 2.0.17 — a safer-looking Secure Checkout

- **"Your purchase is safe & secure" badge** under the two checkout columns: green shield, **SSL secured / Safe checkout / Trusted payments** pills, three short reassurances (encrypted connection, secure card payments, tickets emailed as soon as payment is confirmed) and the card logos.
- **Coupon box always open:** the title just says **Have a coupon?** (no more "Click here to enter your code"), with the coupon field and **Apply coupon** button shown right away.
- **We accept all major credit cards:** Visa, Mastercard and American Express logos in a neat box just above **Place order**.
- Works with any theme, in day and night mode and on phones. (The coupon box only shows when coupons are turned on in WooCommerce → Settings → General.)

## What's new in 2.0.16 — guest emails that work, and an Email contacts setting

- **Fixed:** **Email your guests** on the organizer's **My Events** page opened the home page on WordPress sites. It now opens the email screen.
- **Organizers** can email the guests of **any events they pick**: current or past, one or several at once (with **Current events / All / None** shortcuts), everyone who came to any of their events, or **people who might like an event** (guests of similar events: same category or same organizer). Good for event updates, reminders and invitations. Send now, schedule, or send yourself a test first.
- **✉️ Email guests** buttons on each event in **My Events** and on each event's **Attendees** page open the email screen with that event already picked.
- **Admin → 📣 Email campaigns:** email all attendees, all organizers, everyone, or the guests of events you pick.
- **New setting: Admin → Settings → 📇 Email contacts.** Shows how many attendee and organizer email addresses you have, where they came from and how many unsubscribed. Choose which addresses go into the contacts list: attendee accounts, ticket buyers, guests named on tickets, organizer accounts, organizers in Admin → Organizers. Turn organizer guest emails on or off, set how many emails each organizer can send a day, and **download all contacts as a CSV**.
- **Big lists** are sent in batches in the background (WordPress: 40 a minute) with a live **Sending x/y** status and a **Stop** button, so the site never slows down.
- A clear warning shows when email sending isn't connected yet (emails are only saved for preview until **Send real emails** is on).

## What's new in 2.0.15 — checkout headings

- **Secure Checkout:** the **Billing details** title now sits above its box, lined up with **Your order** (same size and position). **Additional information** gets the same look, and the gap under **Your order** is gone. This change is in the theme; the plugin only gets a new version number so the two stay matched.

## What's new in 2.0.14 — one clock everywhere, email campaigns, phone fixes

- **One countdown clock everywhere:** the big blue-to-orange clock from the event page is now used on the home-page event cards, the calendar, the ticket types ("On sale in" / "Sales end in", replacing the small red and green ones) and My Tickets.
- **Clock setting:** Admin Panel → Settings → **Countdown clock** has 5 looks (Classic, Midnight, Flip clock, Light, Neon) with live previews, plus a **Show seconds** switch.
- **Email campaigns (admin):** Admin Panel → **📣 Email campaigns**. Email all attendees, all organizers, everyone, or the guests of one event. Send now or schedule a date and time, send yourself a test, cancel scheduled emails.
- **"You might like this" emails:** pick an event to promote and choose **People who might like an event**. It emails guests of similar events (same category and/or organizer) who don't have tickets yet. **✨ Write it for me** drafts the email. Optional **Automatic suggestions** do this by themselves when a new event goes live (you can cancel each one before it sends).
- **Email campaigns (organizers):** Organizer Dashboard → **📣 Email your guests**, for their own guests only (up to 10 campaigns a day).
- Every campaign email has the event flyer, a **Get tickets** button and an **Unsubscribe** link; unsubscribed people are always left out.
- **Phones:** the header always fits (the ☰ menu is never pushed off the screen) and pages no longer slide sideways. On laptops, header links that don't fit fold into the ☰ menu instead of pushing the cart and day/night switch off the edge.
- **Theme:** with the plugin on, the header is always the TicketJunkies header (no WordPress menu, About link or second menu button).

## What's new in 2.0.13 — theme fixes

- **Share icons fixed:** the theme was painting every button orange, which hid the share icons (copy link, more options, the share button on event cards and the round share button on phones). TicketJunkies screens now keep their own look.
- **Small footer back:** the theme no longer shows WordPress widget columns (Archives, Categories) in the footer. They can be turned on in **Appearance → Customize → TicketJunkies Theme** if ever wanted.
- Plugin re-released as 2.0.13 with no changes so the versions stay matched.

## What's new in 2.0.12 — full-width Settings page

- **Admin Panel → Settings** now uses the whole width of the page. Every box (Service fees, reCAPTCHA, Maps & weather, Preloader, Log in & security, Email & text notifications, Your administrator account) runs edge to edge.
- Titles, explanations and buttons in each box are centred, and the fields spread across the page in columns (2–3 side by side on a computer, one under another on a phone).
- The 8 preloader icons sit in a single row.
- Same change in the stand-alone site and the WordPress plugin. The theme is re-released as 2.0.12 with no changes so the versions stay matched.

## What's new in 2.0.11 — the TicketJunkies theme
Every release now comes with **three downloads**:

| File | What it is | Updates |
|---|---|---|
| `ticketjunkies-wordpress-plugin.zip` | The plugin (tickets, cart, dashboards…) | From GitHub, under **Plugins** |
| `ticketjunkies-theme.zip` | The **TicketJunkies** theme (look of the whole site) | From GitHub, under **Appearance → Themes**, with the same version number as the plugin |
| `ticketjunkies-child-theme.zip` | **TicketJunkies Child**: the place for *your* customisations | Never updated, so your changes are always kept |

**The theme**
- Built for Elementor: TicketJunkies pages and any page built with Elementor fill the screen. Elementor Pro header, footer and template locations are supported.
- WooCommerce pages (Secure Checkout, order received, My account) match your colours, in day and night mode.
- Day / night / auto switch, which follows the plugin.
- **Appearance → Customize → TicketJunkies Theme**, no code needed:
  - Header: TicketJunkies app header, theme header with your own menu, or none.
  - Footer: same three choices.
  - Brand colours, which also recolour the ticket screens. Leave them empty to keep Elementor's Global Colors.
  - Fonts, page width, corner roundness and footer text.
- Header menu, footer menu, and three footer widget columns.
- When a new version is released, **Update now** appears under **Appearance → Themes**. **Check GitHub for theme updates** checks right away.

**How to install**
1. **Appearance → Themes → Add New → Upload Theme** → `ticketjunkies-theme.zip` → **Install** (don't activate yet).
2. Upload `ticketjunkies-child-theme.zip` the same way → **Activate** "TicketJunkies Child".
3. Your own CSS goes in the child theme's `style.css`, and PHP in its `functions.php` (Appearance → Theme File Editor, or by FTP). To change a page layout, copy the file from the main theme into the child theme and edit the copy.

## What's new in 2.0.10 — no extra Checkout page before payment
- **Buyers now go straight from the cart to the secure checkout.** The steps are: pick tickets and add the attendee details → **Go to Cart** → **🔒 Checkout** → the WooCommerce **Secure Checkout** page, where the card is entered. The in-between TicketJunkies "Checkout" page that only had a "Continue" button is gone.
- **The "I'm not a robot" check moved into the cart**, just above the **Checkout** button. That check was the reason for the extra page. Without the tick, the cart says so and stays put.
- **Free tickets are issued right from the cart.** There's nothing to pay, so the "You're going!" screen appears straight away.
- After logging in or creating an account from the cart, the buyer continues straight on to checkout.
- Old links to the removed page send buyers back to the cart.

## What's new in 2.0.9 — Elementor stays on the page you're editing
- **Editing a page with Elementor no longer jumps to the Event page.** In the editor's preview, the TicketJunkies screen on a page could send the preview somewhere else. The Ticket Cart page, for example, opened a sample event and ended up on the Event page, so Elementor showed the wrong page. While Elementor is editing, TicketJunkies now never leaves the page. If a step would normally open another page, the preview shows a short note instead (for example "On the live site this step opens the Event page").
- **The Ticket Cart page opens the cart.** Visiting `/ticket-cart/` directly now shows the cart instead of forwarding to an event.
- **No sign-outs while you edit.** The "signed out after being away" timer is paused inside the Elementor editor, because you work in the editor panel and not in the page itself.

## What's new in 2.0.8 — "Go to Cart" works again
- **Tickets go into the cart again.** The cart lives on the TicketJunkies **Checkout** page. On the live site that page had been unpublished, and a WooCommerce page called "Checkout" had taken its address (`/checkout/`). **Go to Cart** therefore had nowhere to go: it landed on the home page and the tickets never showed up in a cart.
- **The cart page now repairs itself.** It is called **Ticket Cart** and has its own address, `/ticket-cart/`, so it can't clash with WooCommerce's own Checkout page again. If it is ever deleted, unpublished or taken over by WooCommerce, the plugin rebuilds it automatically and shows a note in the dashboard. The Event page is protected the same way.
- Two pages, two jobs: **Ticket Cart** (`/ticket-cart/`) is where buyers review tickets and attendees. WooCommerce's **Checkout** page is where they type their card. Keep both published.

## What's new in 2.0.7 — checkout page fixed (card form + Elementor)
- **Buyers can enter their card details again.** WooCommerce had no checkout page of its own: when it was installed it found the TicketJunkies page called "Checkout" and treated that as its payment page, or ended up with none at all. Buyers were sent back to the TicketJunkies screen or the home page and never saw the card form. The plugin now makes sure WooCommerce always has its own **Secure Checkout** page (address `/secure-checkout/`, built with Elementor) holding the WooCommerce checkout form, which works with every payment gateway. It reuses an existing WooCommerce checkout page if one exists, and repairs the setting automatically if it ever points at a TicketJunkies page again.
- **The checkout page can be edited with Elementor.** WooCommerce used to bounce its checkout page to the cart whenever the cart was empty, including inside the Elementor editor. Editors can now open it normally.
- **Security settings no longer block payment boxes or the Elementor editor.** The site's security header had switched off "payment" features, which card boxes from payment companies and Apple Pay / Google Pay need. That's allowed again. Framing is now limited to the site's own addresses (http and https), so Elementor's editor can show the page while other sites still can't put it in a frame.
- There are now two different pages: the TicketJunkies **Checkout** page (`/checkout/`) shows the order summary, and the WooCommerce **Secure Checkout** page is where the card is typed in.

## What's new in 2.0.6 — Sandbox removed
- **The Admin Panel's 🧪 Sandbox tab is gone**, together with everything that belonged to it: simulated test sales, test tickets, "[TEST]" emails and texts sent to the admin, the **Include sandbox tests** option and the test column in sales reports, **Test** badges on orders, attendees and messages, and the phone-link QR code.
- **Leftover test data is cleaned up automatically:** any old sandbox test orders and test messages are deleted once when you update. They never counted toward sales, payouts or ticket inventory, so your numbers don't change.
- The **Send test email** and **Send test text** buttons in **Admin → Settings** are kept. They only check that your email and SMS providers work.

## What's new in 2.0.5 — new ticket buying steps
Buying tickets now follows five clear steps, shown in a step bar at the top:

1. **Select tickets** — pick the ticket type(s) and how many on the event page.
2. **Attendee information** — one box per ticket with **First name, Last name, Email and Mobile number**. Every field is required. **Go to Cart** stays greyed out and shows what is missing (in red) until every box is filled in correctly. The first ticket is filled in from your account to save typing.
3. **Cart** — review everything, change quantities, edit any attendee's details, remove a single ticket (**✕ Remove**) or a whole event (**✕ Remove event**). Changes are saved as you type.
4. **Checkout** — the **🔒 Checkout** button only works when every attendee is complete.
5. **Payment** — the checkout page now only asks for payment. On WordPress the buyer goes straight to the store's secure WooCommerce checkout.

Also:
- Each ticket keeps its own attendee's name, email and mobile number, and each attendee gets their own QR ticket by email. The organizer's attendee list and CSV export now include the attendee's phone number.
- The server enforces the same rules, so tickets can't be bought without full attendee details. After WooCommerce has already taken payment, tickets are always issued.
- The cart is kept until payment succeeds, so a declined card can try again without re-entering anything.

## What's new in 2.0.4 — real payments through WooCommerce
- **Paid tickets are charged by your WooCommerce payment gateway.** The old card form was a demo: it only checked that a card number *looked* valid and never contacted a bank, so any card (even a locked one) "worked" and no money was taken. It is removed from the WordPress plugin.
- **Every ticket type is a WooCommerce product** (hidden from the shop, category *Event tickets*), kept in sync automatically: name, price, sold/cancelled state. Existing events are synced when you update the plugin.
- **Checkout:** buyers fill in their ticket details on the event checkout, then click *Continue to secure payment* and pay on your WooCommerce checkout page. The TicketJunkies service fee is added as a *Ticket service fee* line.
- **Tickets are issued only after the payment is approved** (order status Processing or Completed). Declined, failed, pending and on-hold payments get no tickets. Bank-transfer / cheque orders get their tickets when you mark them Processing.
- **Refunds:** refunding a ticket order in the TicketJunkies Admin Panel refunds the payment through WooCommerce (automatically if your gateway supports refunds). Refunding or cancelling the whole order in WooCommerce cancels its tickets.
- **Free tickets** still go straight through without the store checkout.
- Requires WooCommerce with at least one payment method switched on. Without it, paid tickets can't be bought (the site says online payments aren't available).

## What's new in 2.0.3
- **Reorder ticket types:** in Create / Edit event, drag a ticket by its ⠿ handle (or use the ↑ ↓ buttons) to set the order. Click **Save changes** and the event page shows the tickets in that order. Works with a mouse and on phones/tablets.

## What's new in 2.0.2
- **Secure checkout badge:** a green shield-and-lock "Your purchase is 100% secure" badge at the bottom of checkout, with small, centered Visa, Mastercard and American Express logos under "We accept these cards".
- **Footer:** the "Get the app" link is removed.
- **Admin → Users → (organizer) → Events posted:** an *Assign to organizer…* picker moves an event (all dates of a recurring event) to another organizer. Both organizers get an email.
- **Ticket types that are on sale** (organizers and admins):
  - **Edit** anything, including the price. People who already bought keep the price they paid; revenue is counted from what buyers actually paid.
  - **🚫 Cancel** stops sales; buyers can't see or buy it. **↺ Resume sales** puts it back on sale.
  - **🗑 Delete** removes it. If tickets were already sold, those tickets stay valid and stay in reports; refunds can be made from Orders.

## What's new in 2.0.1
- **My Events** in the menu (organizers and admins) now sits in a TicketJunkies-green box.
- **My Tickets / My Dashboard** in the menu now sits in a white box.

## Put it on WordPress (the short version)
1. Install the free **Elementor** plugin and the **Hello Elementor** theme.
2. Download [`dist/ticketjunkies-wordpress-plugin.zip`](dist/ticketjunkies-wordpress-plugin.zip). In WordPress, go to **Plugins → Add New → Upload Plugin**, choose the zip, and click **Activate**.
3. Open **🎟️ TicketJunkies → Start here**. All pages (Home, Event, Checkout, dashboards, Admin Panel, Log in, Create account) are created for you as Elementor pages.
4. Set **Settings → Reading → Homepage** to *Home*, **Settings → Permalinks** to *Post name*, and **Settings → General → Timezone** to *Nassau*.

Step-by-step guide: [`WORDPRESS-INSTALL.md`](WORDPRESS-INSTALL.md)

## Connected to WordPress (automatic updates)
The plugin checks this repository's **Releases** for new versions. When a newer release is published, your WordPress dashboard shows **"Update available"** for TicketJunkies on the **Plugins** screen, and you update in one click, or turn on **Enable auto-updates** to have it update by itself.

- Check right away with **Plugins → TicketJunkies → Check GitHub for updates**.
- **Publishing a new version (developers):**
  1. Change `Version:` and `TJ_VERSION` in `wordpress-plugin/ticketjunkies.php`.
  2. Rebuild `dist/ticketjunkies-wordpress-plugin.zip`, then commit and push.
  3. Run `gh release create v2.0.1 dist/ticketjunkies-wordpress-plugin.zip`. The release must include a file named exactly `ticketjunkies-wordpress-plugin.zip`.

## Features
- Events with flyers, several organizers, several venues, maps and weather
- Shows 1, 2 or 3 times a day (Morning, Midday, Evening), on one day, several days, or any mix of days and times. Each show has its own tickets
- Ticket types (public or private), free tickets, complimentary tickets, fees of 3.5% + $0.99
- Account required at checkout. QR-code tickets by email and text, PDF ticket downloads, resend tickets
- Attendee dashboard, organizer dashboard with check-in, and an Admin Panel (users, organizers, venues, events, orders, reports, emails and texts, settings)
- Reports with PDF, Word, Excel and CSV downloads
- Light, dark and automatic themes; works on phones, tablets and computers
- **Mobile apps:** installable app with offline tickets, the **TJ Scanner** door check-in app (works on iPhone and Android), and App Store / Google Play builds in [`mobile-app`](mobile-app)
- **Fast:** compressed files, browser caching, lazy-loaded images, automatic flyer resizing, scripts that don't block the page
- **Social media ready:** link previews for Facebook, WhatsApp, Instagram, X, LinkedIn and iMessage, share buttons on every event, and Google "Event" rich results
- **Works in all modern browsers:** Chrome, Safari (Mac, iPhone, iPad), Firefox, Edge and Samsung Internet, with fallbacks for older Safari

## Privacy
Customer accounts, orders and uploaded images are **not** stored in this repository (see `.gitignore`). Full card numbers are never stored anywhere.

## Run the stand-alone version
```
cd node-site
node server.mjs 4321
```
Then open http://localhost:4321. It needs Node.js 20 or newer, with no extra packages.
