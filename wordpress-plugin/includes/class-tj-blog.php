<?php
/**
 * TicketJunkies blog.
 * - [tj_blog]: the blog page (featured post, category filter, post cards, pages). Shows normal WordPress posts:
 *   write new ones in Posts → Add New and they appear here automatically.
 * - Six starter posts about TicketJunkies are published once (never again, and never over a post with the same address).
 * - Posts without a featured image get a real photo: the starter posts have their own (assets/img/blog/<slug>.jpg),
 *   any other post gets a general events photo (assets/img/blog/general.jpg). Filter "tj_blog_photo" to change it.
 * - The starter posts get their photo set as the featured image once (option tj_blog_photos_v1).
 */
if (!defined('ABSPATH')) exit;

class TJ_Blog {
  const PER_PAGE = 9;

  public static function init() {
    add_shortcode('tj_blog', array(__CLASS__, 'shortcode'));
    add_action('admin_init', array(__CLASS__, 'setup_once'), 20);
    add_action('admin_init', array(__CLASS__, 'photos_once'), 21);
    add_filter('the_content', array(__CLASS__, 'post_footer'), 20);
  }

  // =====================================================================
  // Blog page
  // =====================================================================
  public static function emoji($id) {
    $e = trim((string) get_post_meta($id, 'tj_emoji', true));
    if ($e !== '') return $e;
    $cats = wp_get_post_categories($id, array('fields' => 'slugs'));
    if (in_array('for-organizers', $cats, true)) return '🚀';
    if (in_array('things-to-do', $cats, true)) return '🌴';
    return '🎟️';
  }
  public static function read_time($id) {
    $w = str_word_count(wp_strip_all_tags(get_post_field('post_content', $id)));
    return max(1, (int) ceil($w / 200)) . ' min read';
  }
  private static function cover($id, $size) {
    if (has_post_thumbnail($id)) return '<div class="tj-blog-img">' . get_the_post_thumbnail($id, $size, array('loading' => 'lazy')) . '</div>';
    $url = self::photo_url($id);
    if ($url) return '<div class="tj-blog-img"><img src="' . esc_url($url) . '" alt="" loading="lazy" decoding="async" width="1600" height="900"></div>';
    $hue = (int) (abs(crc32((string) $id)) % 4);
    return '<div class="tj-blog-img tj-blog-art g' . $hue . '"><div class="tj-blog-emoji" aria-hidden="true">' . esc_html(self::emoji($id)) . '</div></div>';
  }
  /** Shipped photo for a post with no featured image: its own (starter posts) or the general events photo. */
  public static function photo_file($id) {
    $dir = TJ_DIR . 'assets/img/blog/';
    $slug = sanitize_file_name((string) get_post_field('post_name', $id));
    if ($slug !== '' && is_readable($dir . $slug . '.jpg')) return $slug . '.jpg';
    return is_readable($dir . 'general.jpg') ? 'general.jpg' : '';
  }
  public static function photo_url($id) {
    $f = self::photo_file($id);
    $url = $f ? TJ_URL . 'assets/img/blog/' . $f . '?v=' . TJ_VERSION : '';
    return (string) apply_filters('tj_blog_photo', $url, $id);
  }
  /** Once: give the starter posts their photo as the featured image (posts that already have one are left alone). */
  public static function photos_once() {
    if (get_option('tj_blog_photos_v1') || !current_user_can('manage_options') || !get_option('tj_blog_v1')) return;
    update_option('tj_blog_photos_v1', self::attach_photos(), false);
  }
  public static function attach_photos() {
    require_once ABSPATH . 'wp-admin/includes/image.php';
    $done = array();
    foreach (self::posts() as $p) {
      $post = get_page_by_path($p['slug'], OBJECT, 'post');
      $file = TJ_DIR . 'assets/img/blog/' . $p['slug'] . '.jpg';
      if (!$post || has_post_thumbnail($post->ID) || !is_readable($file)) { $done[$p['slug']] = 'skipped'; continue; }
      $up = wp_upload_bits('tj-blog-' . $p['slug'] . '.jpg', null, file_get_contents($file));
      if (!empty($up['error'])) { $done[$p['slug']] = 'error'; continue; }
      $aid = wp_insert_attachment(array('post_mime_type' => 'image/jpeg', 'post_title' => get_the_title($post), 'post_status' => 'inherit'), $up['file'], $post->ID);
      if (!$aid || is_wp_error($aid)) { $done[$p['slug']] = 'error'; continue; }
      wp_update_attachment_metadata($aid, wp_generate_attachment_metadata($aid, $up['file']));
      update_post_meta($aid, '_wp_attachment_image_alt', get_the_title($post));
      set_post_thumbnail($post->ID, $aid);
      $done[$p['slug']] = $aid;
    }
    return $done;
  }
  /** Paragraph text of a post (headings, buttons and shortcodes left out). */
  private static function body_text($p) {
    $html = strip_shortcodes((string) $p->post_content);
    $txt = preg_match_all('#<p[^>]*>(.*?)</p>#si', $html, $m) ? implode(' ', $m[1]) : $html;
    return trim(preg_replace('/\s+/', ' ', html_entity_decode(wp_strip_all_tags($txt), ENT_QUOTES, 'UTF-8')));
  }
  /** Card text: the excerpt, then the start of the post itself, up to $n words. */
  public static function summary($p, $n) {
    $ex = has_excerpt($p->ID) ? trim(wp_strip_all_tags(get_the_excerpt($p))) : '';
    $body = self::body_text($p);
    if ($ex === '') return wp_trim_words($body, $n);
    $left = $n - str_word_count($ex);
    if ($left < 8 || $body === '') return $ex;
    $lead = implode(' ', array_slice(preg_split('/\s+/', $ex), 0, 5));
    if ($lead !== '' && stripos($body, $lead) === 0) return wp_trim_words($body, $n);
    return $ex . ' ' . wp_trim_words($body, $left);
  }
  /** The post's section headings (H2), for the "In this post" list. */
  public static function headings($p, $max = 0) {
    if (!preg_match_all('#<h2[^>]*>(.*?)</h2>#si', (string) $p->post_content, $m)) return array();
    $h = array_values(array_filter(array_map(function ($x) { return trim(html_entity_decode(wp_strip_all_tags($x), ENT_QUOTES, 'UTF-8')); }, $m[1])));
    return $max ? array_slice($h, 0, $max) : $h;
  }
  /** One blog card. Only block elements and no line breaks, so WordPress's auto-paragraphs (wpautop) can't break it apart. */
  private static function card($p, $big = false) {
    $cat = array_values(array_filter(get_the_category($p->ID), function ($c) { return (int) $c->term_id !== (int) get_option('default_category'); }));
    $url = esc_url(get_permalink($p));
    $toc = self::headings($p, $big ? 5 : 3);
    $list = '';
    if ($toc) {
      $list = '<div class="tj-blog-toc"><div class="tj-blog-toc-h">In this post</div><ul>';
      foreach ($toc as $h) $list .= '<li>' . esc_html($h) . '</li>';
      $list .= '</ul></div>';
    }
    return '<article class="tj-blog-card' . ($big ? ' big' : '') . '">' . self::cover($p->ID, $big ? 'large' : 'medium_large')
      . '<div class="tj-blog-body"><div class="tj-blog-cat">' . ($cat ? esc_html($cat[0]->name) : '') . '</div>'
      . '<h3 class="tj-blog-title"><a href="' . $url . '">' . esc_html(get_the_title($p)) . '</a></h3>'
      . '<div class="tj-blog-ex">' . esc_html(self::summary($p, $big ? 75 : 38)) . '</div>' . $list
      . '<div class="tj-blog-foot"><div class="tj-blog-meta">' . esc_html(get_the_date('', $p)) . ' · ' . esc_html(self::read_time($p->ID)) . '</div>'
      . '<div class="tj-blog-more" aria-hidden="true">Read more →</div></div></div></article>';
  }
  public static function shortcode($atts = array()) {
    $page = isset($_GET['bp']) ? max(1, (int) $_GET['bp']) : 1;
    $cat = isset($_GET['topic']) ? sanitize_title(wp_unslash($_GET['topic'])) : '';
    $atts = is_array($atts) ? $atts : array();
    $per = !empty($atts['per_page']) ? max(1, min(30, (int) $atts['per_page'])) : self::PER_PAGE;
    $args = array('post_type' => 'post', 'post_status' => 'publish', 'posts_per_page' => $per, 'paged' => $page, 'ignore_sticky_posts' => false);
    if ($cat !== '') $args['category_name'] = $cat;
    $q = new WP_Query($args);
    $base = remove_query_arg(array('bp', 'topic'));
    $o = '<div class="tj-blog">';
    if (!isset($atts['hero']) || $atts['hero']) $o .= '<div class="tj-info-hero tj-blog-hero"><span class="tj-info-kicker">The TicketJunkies Blog</span><h1>Stories, tips &amp; what\'s on</h1><p>Guides to buying and using your tickets, ideas for your next night out, and everything organizers need to sell out their events.</p></div>';
    // topic chips
    $cats = isset($atts['topics']) && !$atts['topics'] ? array() : get_categories(array('hide_empty' => true, 'exclude' => array((int) get_option('default_category'))));
    if ($cats) {
      $o .= '<nav class="tj-blog-topics" aria-label="Blog topics"><a href="' . esc_url($base) . '" class="' . ($cat === '' ? 'on' : '') . '">All posts</a>';
      foreach ($cats as $c) $o .= '<a href="' . esc_url(add_query_arg('topic', $c->slug, $base)) . '" class="' . ($cat === $c->slug ? 'on' : '') . '">' . esc_html($c->name) . '</a>';
      $o .= '</nav>';
    }
    if (!$q->have_posts()) {
      $o .= '<div class="tj-info-band"><p>No posts here yet. Check back soon!</p></div></div>';
      return $o;
    }
    $posts = $q->posts;
    if ($page === 1 && (!isset($atts['big']) || $atts['big'])) { $o .= self::card(array_shift($posts), true); }
    if ($posts) { $o .= '<div class="tj-blog-grid">'; foreach ($posts as $p) $o .= self::card($p); $o .= '</div>'; }
    if ($q->max_num_pages > 1) {
      $o .= '<nav class="tj-blog-pages" aria-label="More posts">';
      if ($page > 1) $o .= '<a href="' . esc_url(add_query_arg(array('bp' => $page - 1, 'topic' => $cat ?: null), $base)) . '">← Newer posts</a>';
      $o .= '<span>Page ' . $page . ' of ' . (int) $q->max_num_pages . '</span>';
      if ($page < $q->max_num_pages) $o .= '<a href="' . esc_url(add_query_arg(array('bp' => $page + 1, 'topic' => $cat ?: null), $base)) . '">Older posts →</a>';
      $o .= '</nav>';
    }
    wp_reset_postdata();
    return $o . '</div>';
  }

  /**
   * A single blog post laid out like the other site pages: full-width banner with the post's photo,
   * then the post next to a side column (In this post, More from the blog, Topics), then older/newer posts.
   * Called by the TicketJunkies theme's single.php inside the loop.
   */
  public static function single_page() {
    $p = get_post();
    if (!$p) return;
    $id = $p->ID;
    $cats = array_values(array_filter(get_the_category($id), function ($c) { return (int) $c->term_id !== (int) get_option('default_category'); }));
    $photo = has_post_thumbnail($id) ? get_the_post_thumbnail_url($id, 'full') : self::photo_url($id);
    $blog = self::blog_url();
    $content = apply_filters('the_content', get_the_content());
    $toc = array();
    $content = preg_replace_callback('#<h2([^>]*)>(.*?)</h2>#si', function ($m) use (&$toc) {
      $t = trim(html_entity_decode(wp_strip_all_tags($m[2]), ENT_QUOTES, 'UTF-8'));
      if ($t === '') return $m[0];
      if (preg_match('/\sid=["\']([^"\']+)/', $m[1], $x)) $hid = $x[1];
      else { $hid = 'tj-' . sanitize_title($t) . '-' . (count($toc) + 1); $m[1] .= ' id="' . esc_attr($hid) . '"'; }
      $toc[] = array($hid, $t);
      return '<h2' . $m[1] . '>' . $m[2] . '</h2>';
    }, $content);
    ob_start();
    if (comments_open() || get_comments_number()) comments_template();
    $comments = ob_get_clean();
    $more = get_posts(array('numberposts' => 3, 'post__not_in' => array($id), 'category' => $cats ? $cats[0]->term_id : 0, 'post_status' => 'publish'));
    if (count($more) < 3) $more = array_merge($more, get_posts(array('numberposts' => 3 - count($more), 'post__not_in' => array_merge(array($id), wp_list_pluck($more, 'ID')), 'post_status' => 'publish')));
    $o = '<div class="tj-info-page tj-post-page">';
    $o .= '<div class="tj-info-hero tj-post-hero' . ($photo ? ' tj-hero-photo' : '') . '"' . ($photo ? ' style="--tj-ban:url(\'' . esc_url($photo) . '\')"' : '') . '>';
    $o .= '<div class="tj-post-kickers">' . ($blog ? '<a class="tj-info-kicker" href="' . esc_url($blog) . '">← Blog</a>' : '') . ($cats ? '<a class="tj-info-kicker" href="' . esc_url(add_query_arg('topic', $cats[0]->slug, $blog ?: home_url('/'))) . '">' . esc_html($cats[0]->name) . '</a>' : '') . '</div>';
    $o .= '<h1>' . esc_html(get_the_title($p)) . '</h1>';
    if (has_excerpt($id)) $o .= '<p>' . esc_html(get_the_excerpt($p)) . '</p>';
    $o .= '<div class="tj-post-facts"><span>📅 ' . esc_html(get_the_date('', $p)) . '</span><span>⏱️ ' . esc_html(self::read_time($id)) . '</span>' . ($toc ? '<span>📑 ' . count($toc) . ' sections</span>' : '') . '</div></div>';
    $o .= '<div class="tj-post-layout"><article id="post-' . (int) $id . '" class="' . esc_attr(implode(' ', get_post_class('tj-post-main', $id))) . '">' . $content . wp_link_pages(array('echo' => 0));
    $tags = get_the_tag_list('<p class="tj-post-tags">🏷️ ', ', ', '</p>', $id);
    if ($tags && !is_wp_error($tags)) $o .= $tags;
    $o .= $comments . '</article><aside class="tj-post-side">';
    if ($toc) {
      $o .= '<div class="tj-post-box"><h3>In this post</h3><ul class="tj-post-toc">';
      foreach ($toc as $t) $o .= '<li><a href="#' . esc_attr($t[0]) . '">' . esc_html($t[1]) . '</a></li>';
      $o .= '</ul></div>';
    }
    if ($more) {
      $o .= '<div class="tj-post-box"><h3>More from the blog</h3>';
      foreach ($more as $m) {
        $img = has_post_thumbnail($m->ID) ? get_the_post_thumbnail_url($m->ID, 'medium') : self::photo_url($m->ID);
        $o .= '<a class="tj-post-mini" href="' . esc_url(get_permalink($m)) . '">' . ($img ? '<img src="' . esc_url($img) . '" alt="" loading="lazy">' : '<span class="tj-post-mini-ph"></span>') . '<span><strong>' . esc_html(get_the_title($m)) . '</strong><small>' . esc_html(get_the_date('', $m)) . ' · ' . esc_html(self::read_time($m->ID)) . '</small></span></a>';
      }
      $o .= '</div>';
    }
    $all = get_categories(array('hide_empty' => true, 'exclude' => array((int) get_option('default_category'))));
    if ($all && $blog) {
      $o .= '<div class="tj-post-box"><h3>Topics</h3><div class="tj-post-topics">';
      foreach ($all as $c) $o .= '<a href="' . esc_url(add_query_arg('topic', $c->slug, $blog)) . '">' . esc_html($c->name) . '</a>';
      $o .= '</div></div>';
    }
    $o .= '</aside></div>';
    $prev = get_previous_post(); $next = get_next_post();
    if ($prev || $next) {
      $o .= '<nav class="tj-post-nav" aria-label="More posts">';
      $o .= $prev ? '<a class="prev" href="' . esc_url(get_permalink($prev)) . '"><small>← Older post</small><strong>' . esc_html(get_the_title($prev)) . '</strong></a>' : '<span></span>';
      $o .= $next ? '<a class="next" href="' . esc_url(get_permalink($next)) . '"><small>Newer post →</small><strong>' . esc_html(get_the_title($next)) . '</strong></a>' : '<span></span>';
      $o .= '</nav>';
    }
    echo $o . '</div>';
  }

  /** At the end of every blog post: a small "find your next event / sell tickets" box. */
  public static function post_footer($html) {
    if (!is_singular('post') || !in_the_loop() || !is_main_query()) return $html;
    $home = home_url('/');
    $sell = function_exists('tj_route_url') ? tj_route_url('#/register?role=organizer') : $home;
    $blog = self::blog_url();
    return $html . '<div class="tj-post-cta"><div><strong>Ready for your next night out?</strong><span>Find events on TicketJunkies, or start selling tickets to your own.</span></div>'
      . '<div class="tj-post-cta-btns"><a class="tj-info-btn" href="' . esc_url($home) . '">Browse events</a><a class="tj-info-btn alt" href="' . esc_url($sell) . '">Sell tickets</a></div></div>'
      . ($blog ? '<p class="tj-post-back"><a href="' . esc_url($blog) . '">← Back to the blog</a></p>' : '');
  }
  public static function blog_page() {
    foreach (array('blogs', 'blog') as $s) { $p = get_page_by_path($s, OBJECT, 'page'); if ($p && $p->post_status === 'publish') return $p; }
    $pf = (int) get_option('page_for_posts');
    return $pf ? get_post($pf) : null;
  }
  public static function blog_url() { $p = self::blog_page(); return $p ? get_permalink($p) : ''; }

  // =====================================================================
  // Starter posts (once)
  // =====================================================================
  public static function setup_once() {
    if (get_option('tj_blog_v1') || !current_user_can('manage_options')) return;
    update_option('tj_blog_v1', self::create_posts(), false);
    if (class_exists('TJ_Pages')) TJ_Pages::fill(false, array('blog'));
  }
  public static function create_posts() {
    $cats = array();
    foreach (array('guides' => 'Guides', 'for-organizers' => 'For organizers', 'things-to-do' => 'Things to do') as $slug => $name) {
      $t = get_term_by('slug', $slug, 'category');
      if (!$t) { $r = wp_insert_term($name, 'category', array('slug' => $slug)); $cats[$slug] = is_wp_error($r) ? 0 : (int) $r['term_id']; }
      else $cats[$slug] = (int) $t->term_id;
    }
    $done = array();
    $posts = self::posts();
    $n = count($posts);
    foreach ($posts as $i => $p) {
      if (get_page_by_path($p['slug'], OBJECT, 'post')) { $done[$p['slug']] = 'exists'; continue; }
      $id = wp_insert_post(array(
        'post_type' => 'post', 'post_status' => 'publish', 'post_title' => $p['title'], 'post_name' => $p['slug'], 'post_excerpt' => $p['excerpt'],
        'post_content' => $p['content'], 'post_category' => array_filter(array($cats[$p['cat']])), 'post_author' => get_current_user_id() ?: 1,
        'post_date' => wp_date('Y-m-d H:i:s', time() - ($n - $i) * DAY_IN_SECONDS), 'comment_status' => 'closed',
      ), true);
      if (is_wp_error($id)) { $done[$p['slug']] = 'failed'; continue; }
      update_post_meta($id, 'tj_emoji', $p['emoji']);
      $done[$p['slug']] = 'created';
    }
    return $done;
  }

  private static function p($t) { return '<!-- wp:paragraph --><p>' . $t . "</p><!-- /wp:paragraph -->\n"; }
  private static function h($t) { return '<!-- wp:heading --><h2 class="wp-block-heading">' . $t . "</h2><!-- /wp:heading -->\n"; }
  private static function ul($items, $ordered = false) {
    $tag = $ordered ? 'ol' : 'ul';
    $o = '<!-- wp:list' . ($ordered ? ' {"ordered":true}' : '') . ' --><' . $tag . ' class="wp-block-list">';
    foreach ($items as $i) $o .= '<!-- wp:list-item --><li>' . $i . '</li><!-- /wp:list-item -->';
    return $o . '</' . $tag . "><!-- /wp:list -->\n";
  }

  public static function posts() {
    $sell = function_exists('tj_route_url') ? esc_url(tj_route_url('#/register?role=organizer')) : esc_url(home_url('/'));
    $dash = function_exists('tj_route_url') ? esc_url(tj_route_url('#/tickets')) : esc_url(home_url('/'));
    $home = esc_url(home_url('/'));
    $contact = class_exists('TJ_Pages') ? esc_url(TJ_Pages::url('contact')) : $home;
    return array(
      array('slug' => 'how-to-buy-tickets-on-ticketjunkies', 'cat' => 'guides', 'emoji' => '🎟️',
        'title' => 'How to buy tickets on TicketJunkies in under a minute',
        'excerpt' => 'From finding an event to walking in with the QR code on your phone, here is everything you need to know about buying tickets on TicketJunkies.',
        'content' => self::p('Found a party, concert or festival you can\'t miss? Getting your tickets on TicketJunkies takes less than a minute. Here\'s how it works, step by step.')
          . self::h('1. Find your event')
          . self::p('Start on the <a href="' . $home . '">home page</a>. Search by name, browse by category, or pick a date. Prefer to stay close to home? Open the map to see what\'s happening near you. Each event page shows the date, time, venue, line-up and the weather forecast for the night.')
          . self::h('2. Choose your tickets')
          . self::p('Pick the ticket types you want (General Admission, VIP, early bird and so on) and how many of each. Some events have free tickets, and some let you choose what to pay with a donation ticket.')
          . self::h('3. Add your guests')
          . self::p('Every ticket has a name on it, so the right person gets in. Add the first and last name, email and mobile number for each guest. Each person gets their own ticket sent straight to them, so nobody has to wait for you at the door.')
          . self::h('4. Check out')
          . self::p('Your cart can hold tickets for several events at once, so you can plan the whole weekend and pay once. You\'ll create a free account, or log in, before paying, so all your tickets are saved in one place. Pay securely with Visa, Mastercard or American Express. Any service fee is shown before you pay.')
          . self::h('5. Get your tickets')
          . self::p('As soon as your payment is confirmed, your tickets arrive by email and text message. They\'re also saved in <a href="' . $dash . '">My Dashboard</a>, where you can download them as a PDF any time.')
          . self::p('<strong>That\'s it!</strong> On the night, just show the QR code on your phone at the door. Questions? <a href="' . $contact . '">Contact us</a> and we\'ll help.')),

      array('slug' => 'how-qr-tickets-work', 'cat' => 'guides', 'emoji' => '📱',
        'title' => 'Your ticket is on your phone: how QR tickets work at the door',
        'excerpt' => 'No printing, no paper, no stress. Here is how your TicketJunkies QR ticket gets you in, and how to keep it safe.',
        'content' => self::p('Every TicketJunkies ticket comes with its own QR code. It\'s your key to the event, and it lives right on your phone.')
          . self::h('Where to find your ticket')
          . self::ul(array('<strong>Email:</strong> each guest gets their ticket in their inbox as soon as the order is paid.', '<strong>Text message:</strong> we also text the ticket link to the mobile number on the ticket.', '<strong>My Dashboard:</strong> every ticket you\'ve bought is saved in <a href="' . $dash . '">My Dashboard</a>. You can also download a PDF to print or keep offline.'))
          . self::h('At the door')
          . self::p('Open your ticket and turn up your screen brightness. Staff scan the QR code with the TicketJunkies Door Scanner and you\'re in. It takes seconds.')
          . self::h('Keep your ticket private')
          . self::p('Each ticket can be scanned <strong>once</strong>. If someone copies your QR code from a screenshot on social media and gets to the door first, your ticket will show as already used. So don\'t post your ticket online, and only share it with the guest it belongs to.')
          . self::h('Quick tips for a smooth entry')
          . self::ul(array('Screenshot your ticket or download the PDF before you leave, in case the venue has weak signal.', 'Bring an ID that matches the name on the ticket. Some events check.', 'Buying for friends? Add their own details at checkout so they get their own tickets and can walk in without you.'))),

      array('slug' => 'sell-tickets-step-by-step-guide-for-organizers', 'cat' => 'for-organizers', 'emoji' => '🚀',
        'title' => 'Sell tickets to your event: a step-by-step guide for organizers',
        'excerpt' => 'Promoter, DJ, venue, church, school or festival team? Here is how to put your event on sale with TicketJunkies today, for free.',
        'content' => self::p('Whether you\'re throwing a beach party, a gospel concert, a comedy night or a school fundraiser, TicketJunkies gives you everything you need to sell tickets and run the door. It\'s free to get started.')
          . self::h('1. Create your organizer account')
          . self::p('<a href="' . $sell . '">Sign up as an organizer</a> with your name, organization and contact details. It only takes a minute.')
          . self::h('2. Create your event')
          . self::p('Click <strong>+ Create Event</strong> and add the essentials: a great title, the date and time, the venue (it appears on a map), a description and an eye-catching flyer or photo.')
          . self::h('3. Set up your tickets')
          . self::ul(array('<strong>Paid tickets</strong> such as Early Bird, General Admission and VIP, each with its own price and quantity.', '<strong>Free tickets</strong> for community events and RSVPs.', '<strong>Donation tickets</strong> where guests choose what to pay, above a minimum you set.', '<strong>Sale dates</strong> to open and close each ticket type automatically.', '<strong>Per-person limits</strong> to keep things fair.'))
          . self::h('4. Publish and share')
          . self::p('Hit <strong>Publish</strong> and your event is live. Use the Share button to post it on WhatsApp, Facebook, X, Telegram and more, or print the event\'s QR code on your flyers.')
          . self::h('5. Run the door')
          . self::p('On the night, open the <strong>Ticket Scanner</strong> on any phone. Scan each guest\'s QR code: valid tickets go green, and copied or already-used tickets are caught straight away. You can watch check-ins live.')
          . self::h('6. Track your sales')
          . self::p('<strong>Sales Reports</strong> show tickets sold, revenue and check-ins as they happen, and you can download your guest list any time. Want to bring guests back next time? Use <strong>Email your guests</strong> to send updates and invitations.')
          . self::p('Ready? <a href="' . $sell . '">Create your free organizer account</a> and have your event on sale today.')),

      array('slug' => '10-ways-to-sell-out-your-next-event', 'cat' => 'for-organizers', 'emoji' => '📈',
        'title' => '10 ways to sell out your next event',
        'excerpt' => 'Tried-and-true tips to fill the room: from early-bird pricing and great flyers to coupon codes and emailing past guests.',
        'content' => self::p('Selling out doesn\'t happen by luck. Here are ten simple things that make a big difference, and how to do each one on TicketJunkies.')
          . self::ul(array(
            '<strong>Launch early.</strong> Put tickets on sale as soon as the date and venue are confirmed. The longer people can buy, the more they will.',
            '<strong>Use early-bird pricing.</strong> Create a cheaper Early Bird ticket with a limited quantity or an end date. Nothing gets people buying like a deadline.',
            '<strong>Make the event page shine.</strong> A strong flyer, a clear title and a description that tells people exactly what to expect: line-up, dress code, age limit and parking.',
            '<strong>Offer a VIP tier.</strong> Some guests will always pay more for a better experience. Give them the option.',
            '<strong>Share everywhere.</strong> Use the Share button to post on WhatsApp, Instagram, Facebook and X. Your event link works everywhere.',
            '<strong>Print the QR code.</strong> Put your event\'s QR code on flyers and posters so people can buy right there on their phone.',
            '<strong>Reward your crew with coupon codes.</strong> Create a code for your promoters, DJs or loyal fans, or a whole batch of single-use codes, and share them in seconds.',
            '<strong>Email past guests.</strong> People who came before are the most likely to come again. Use <strong>Email your guests</strong> to invite them first.',
            '<strong>Remind people as the date gets close.</strong> A "tickets almost gone" post or email in the final week makes undecided fans act.',
            '<strong>Make the door fast.</strong> A smooth entry with the Door Scanner gets people inside and posting about your event while it\'s happening.',
          ), true)
          . self::p('Put these together and watch your sales grow. <a href="' . $sell . '">Start selling on TicketJunkies</a>.')),

      array('slug' => 'coupon-codes-reward-your-fans', 'cat' => 'for-organizers', 'emoji' => '🏷️',
        'title' => 'Coupon codes: how to reward your biggest fans',
        'excerpt' => 'Make one discount code or a whole batch, choose the discount and the limits, and share them in seconds.',
        'content' => self::p('Discount codes are one of the easiest ways to sell more tickets. With TicketJunkies coupon codes you decide who gets a deal, how big it is, and how many times it can be used.')
          . self::h('Ideas that work')
          . self::ul(array('<strong>Promoter codes:</strong> give each promoter their own code and see whose code gets used the most.', '<strong>Fan rewards:</strong> say thank you to regulars with a special discount.', '<strong>Flash sales:</strong> a code that expires in 48 hours creates instant urgency.', '<strong>Group deals:</strong> share a code with a club, school or company.'))
          . self::h('How to create a coupon')
          . self::ul(array('Open <strong>Coupon codes</strong> from your My Events page.', 'Choose your event and the discount: a percentage off, or a dollar amount off each ticket.', 'Make <strong>one code</strong> (type your own, like SUMMER10, or get a random one) or a <strong>batch</strong> of up to 500 unique codes.', 'Optionally set how many times each code can be used and when it expires.', 'Tap <strong>Share</strong> to send it on WhatsApp, text, email and more, or download a whole batch as a spreadsheet.'), true)
          . self::p('Buyers type the code in the <strong>Have a coupon?</strong> box at checkout. The discount comes off the ticket price, and you can see how many times each code has been used, or switch a code off at any time.')),

      array('slug' => 'plan-the-perfect-night-out-in-nassau', 'cat' => 'things-to-do', 'emoji' => '🌴',
        'title' => 'How to plan the perfect night out in Nassau',
        'excerpt' => 'Pick the vibe, round up the crew, sort the ride and get your tickets early. Here is our checklist for a night to remember.',
        'content' => self::p('From beach parties and Afrobeats nights to comedy shows, food festivals and the excitement of a Junkanoo rush, there\'s always something happening in Nassau. Here\'s how to make the most of it.')
          . self::h('Pick your vibe')
          . self::p('Feeling like dancing all night, laughing until it hurts, or eating your way around the islands? Browse events by category on <a href="' . $home . '">TicketJunkies</a> and check the date, venue and line-up before you decide.')
          . self::h('Round up the crew')
          . self::p('Share the event with your friends in one tap. When you\'re ready, buy everyone\'s tickets together: each friend gets their own ticket by email and text, so nobody waits outside for the person with the phone.')
          . self::h('Buy early')
          . self::p('The best-value tickets go first. Early Bird prices and limited VIP spots often sell out weeks before the night.')
          . self::h('Check the details')
          . self::ul(array('<strong>Weather:</strong> outdoor event? Each event page shows the forecast for the night.', '<strong>Dress code and age limit:</strong> listed on the event page by the organizer.', '<strong>Getting there:</strong> open the venue on the map and plan your ride, especially for late finishes.', '<strong>ID:</strong> bring one that matches the name on your ticket.'))
          . self::h('Enjoy it, responsibly')
          . self::p('Stay hydrated, look out for your friends and never drink and drive. Then have the best time. See you at the next one! 🎉')),
    );
  }
}
