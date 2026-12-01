<?php
/**
 * Admin Panel → Speed & Security.
 *
 * Security: blocks AI scrapers / AI agents and hacking tools, blocks addresses that look like attacks (SQL injection,
 * script injection, file probing), limits wrong log-in tries on wp-login.php, locks sensitive server files (.htaccess),
 * turns off XML-RPC and the theme/plugin file editor, and removes the "AI agent" links and files Elementor adds.
 * Speed: pages open faster when a link is hovered (prefetch), shop scripts are only loaded on shop pages, connection
 * hints for fonts and maps, page data sent inside the page, and a short data cache for visitors who are not logged in.
 *
 * Every part can be switched off in the Admin Panel. Settings: option tj_protect. Blocked requests: option tj_protect_log.
 */
if (!defined('ABSPATH')) exit;

class TJ_Protect {
  const OPT = 'tj_protect';
  const LOG = 'tj_protect_log';
  const HT_MARK = 'TicketJunkies Security';
  const HT_STATUS = 'tj_protect_htaccess';

  public static $DEFAULTS = array(
    'aiTrain' => true, 'aiAssist' => true, 'scanners' => true, 'firewall' => true, 'loginGuard' => true,
    'serverFiles' => true, 'xmlrpcOff' => true, 'fileEditOff' => true,
    'prefetch' => true, 'trimScripts' => true, 'preload' => true, 'dataCache' => true,
  );
  /** AI training and data-collection crawlers */
  public static $AI_TRAIN = array('GPTBot', 'ClaudeBot', 'Claude-Web', 'anthropic-ai', 'CCBot', 'Bytespider', 'Amazonbot', 'meta-externalagent', 'FacebookBot', 'Diffbot', 'ImagesiftBot', 'Omgilibot', 'Omgili', 'cohere-ai', 'cohere-training-data-crawler', 'PerplexityBot', 'YouBot', 'Timpibot', 'AI2Bot', 'Ai2Bot-Dolma', 'PanguBot', 'Kangaroo Bot', 'Scrapy', 'img2dataset', 'VelenPublicWebCrawler', 'ICC-Crawler', 'Brightbot', 'TikTokSpider', 'QualifiedBot', 'Crawlspace', 'Factset_spyderbot', 'FirecrawlAgent', 'Webzio', 'ChatGLM-Spider', 'Sidetrade', 'iaskspider', 'Andibot', 'bigsur.ai', 'Cotoyogi', 'aiHitBot', 'Thinkbot', 'SBIntuitionsBot', 'LinerBot', 'Novellum', 'Google-CloudVertexBot', 'EchoboxBot', 'Datenbank Crawler', 'Spider/1.0 (OAI)');
  /** AI assistants and AI search tools that fetch pages for someone (ChatGPT, Claude, Perplexity…) */
  public static $AI_ASSIST = array('ChatGPT-User', 'OAI-SearchBot', 'ChatGPT Agent', 'Claude-User', 'Claude-SearchBot', 'Perplexity-User', 'DuckAssistBot', 'MistralAI-User', 'meta-externalfetcher', 'Gemini-Deep-Research', 'Amzn-User', 'NovaAct', 'Devin/', 'YandexAdditional', 'Operator/', 'Manus-User');
  /** Names that only exist in robots.txt (they use the normal search crawlers, so they can't be blocked by name) */
  public static $AI_TOKENS = array('Google-Extended', 'Applebot-Extended', 'Webzio-Extended', 'cohere-ai');
  /** Hacking and vulnerability-scanning tools */
  public static $SCANNERS = array('sqlmap', 'nikto', 'wpscan', 'nuclei', 'masscan', 'zgrab', 'acunetix', 'netsparker', 'nessus', 'openvas', 'nmap scripting', 'dirbuster', 'gobuster', 'ffuf', 'feroxbuster', 'whatweb', 'wfuzz', 'jorgee', 'w3af', 'arachni', 'commix', 'fimap', 'skipfish', 'xsstrike', 'dotdotpwn', 'zmeu', 'morfeus', 'httrack', 'havij', 'paros', 'webinspect', 'appscan', 'jaeles', 'dalfox', 'CensysInspect', 'Expanse, a Palo Alto', 'InternetMeasurement', 'l9explore', 'l9tcpid', 'Nimbostratus', 'masscan-ng', 'Hello, World', 'sysscan', 'zgrab2');
  /** Addresses that look like attacks */
  private static $FW = array(
    'SQL injection' => '~union(?:\s|\+|/\*.*?\*/)+(?:all(?:\s|\+)+)?select\b|information_schema|load_file\s*\(|into\s+(?:out|dump)file|benchmark\s*\(|\bsleep\s*\(\s*\d|waitfor\s+delay|\'\s*or\s+\'?\d+\'?\s*=\s*\'?\d+~i',
    'Script injection' => '~<\s*/?\s*script\b|javascript\s*:|<[^>]*\bon(?:error|load|mouseover|focus|toggle|animationstart)\s*=|<\s*iframe\b|document\.cookie~i',
    'Path probing' => '~\.\./|\.\.\\\\|/etc/passwd|/proc/self|\b(?:php|phar|expect|zip|glob)://~i',
    'Code injection' => '~base64_decode\s*\(|\beval\s*\(|\bassert\s*\(|shell_exec|passthru\s*\(|\bsystem\s*\(|\$\{jndi:|<\?php~i',
    'File probing' => '~/(?:\.env|\.git|\.svn|\.hg|\.ds_store|\.aws|\.ssh|\.htpasswd|phpmyadmin|adminer\.php|cgi-bin|vendor/phpunit|wp-config\.php[^/?]+|[^/?]*\.(?:sql|bak|old|swp|orig))(?:/|$|\?)~i',
  );
  private static $cache = null;

  // ------------------------------------------------------------------ settings
  public static function get() {
    if (self::$cache !== null) return self::$cache;
    $s = get_option(self::OPT);
    $out = self::$DEFAULTS;
    if (is_array($s)) foreach (self::$DEFAULTS as $k => $v) if (isset($s[$k])) $out[$k] = (bool) $s[$k];
    return self::$cache = $out;
  }
  public static function on($k) { $s = self::get(); return !empty($s[$k]); }

  // ------------------------------------------------------------------ boot
  public static function init() {
    if (self::on('fileEditOff') && !defined('DISALLOW_FILE_EDIT')) define('DISALLOW_FILE_EDIT', true);
    add_action('plugins_loaded', array(__CLASS__, 'gate'), 1);
    add_action('rest_api_init', array(__CLASS__, 'routes'));
    add_filter('tj_harden_xmlrpc', function () { return TJ_Protect::on('xmlrpcOff'); });
    add_filter('robots_txt', array(__CLASS__, 'robots'), PHP_INT_MAX, 2);
    add_action('send_headers', array(__CLASS__, 'headers'), PHP_INT_MAX);
    add_action('template_redirect', array(__CLASS__, 'strip_ai_links'), PHP_INT_MAX);
    add_action('wp_head', array(__CLASS__, 'head_meta'), 1);
    add_action('wp_enqueue_scripts', array(__CLASS__, 'scripts'), 9999);
    add_action('wp_print_footer_scripts', array(__CLASS__, 'scripts'), 1);
    add_action('wp_default_scripts', array(__CLASS__, 'no_migrate'));
    add_filter('wp_resource_hints', array(__CLASS__, 'hints'), 10, 2);
    add_filter('wp_speculation_rules_configuration', array(__CLASS__, 'speculation'));
    add_filter('wp_speculation_rules_href_exclude_paths', array(__CLASS__, 'speculation_exclude'));
    add_action('wp_footer', array(__CLASS__, 'speculation_fallback'), 99);
    if (self::on('loginGuard')) self::login_guard();
    add_action('admin_init', array(__CLASS__, 'maybe_update_server_files'));
  }

  public static function ip() {
    $ip = isset($_SERVER['REMOTE_ADDR']) ? (string) $_SERVER['REMOTE_ADDR'] : '';
    // Behind a proxy on the same machine (private address), the visitor's address is passed along
    if ($ip === '' || !filter_var($ip, FILTER_VALIDATE_IP, FILTER_FLAG_NO_PRIV_RANGE | FILTER_FLAG_NO_RES_RANGE)) {
      foreach (array('HTTP_CF_CONNECTING_IP', 'HTTP_X_REAL_IP', 'HTTP_X_FORWARDED_FOR') as $h) {
        if (!empty($_SERVER[$h])) { $c = trim(explode(',', (string) $_SERVER[$h])[0]); if (filter_var($c, FILTER_VALIDATE_IP)) return $c; }
      }
    }
    return $ip;
  }
  private static function ua() { return isset($_SERVER['HTTP_USER_AGENT']) ? (string) $_SERVER['HTTP_USER_AGENT'] : ''; }
  private static function ua_in($list, $ua) {
    if ($ua === '') return false;
    foreach ($list as $n) if (stripos($ua, $n) !== false) return $n;
    return false;
  }
  private static function path() {
    $u = isset($_SERVER['REQUEST_URI']) ? (string) $_SERVER['REQUEST_URI'] : '/';
    $p = (string) wp_parse_url($u, PHP_URL_PATH);
    $home = (string) wp_parse_url(home_url('/'), PHP_URL_PATH);
    if ($home !== '' && $home !== '/' && strpos($p, rtrim($home, '/')) === 0) $p = substr($p, strlen(rtrim($home, '/')));
    return $p === '' ? '/' : $p;
  }
  private static function deny($reason, $detail, $code = 403) {
    self::record($reason, $detail);
    if (!headers_sent()) {
      status_header($code);
      nocache_headers();
      header('Content-Type: text/plain; charset=utf-8');
      header('X-Robots-Tag: noindex, nofollow');
    }
    echo $code === 404 ? 'Not found' : 'Access denied';
    exit;
  }

  /** Runs first on every request: blocks AI bots, hacking tools, attack-looking addresses and AI-agent files. */
  public static function gate() {
    if ((defined('WP_CLI') && WP_CLI) || (defined('DOING_CRON') && DOING_CRON)) return;
    $script = isset($_SERVER['SCRIPT_NAME']) ? basename((string) $_SERVER['SCRIPT_NAME']) : '';
    if ($script === 'wp-cron.php') return;
    // Admins are never blocked (so you can't lock yourself out)
    if (function_exists('current_user_can') && is_user_logged_in() && current_user_can('manage_options')) return;
    $ua = self::ua();
    $s = self::get();
    if ($s['scanners'] && ($n = self::ua_in(self::$SCANNERS, $ua))) self::deny('Hacking tool', $n);
    if ($s['aiTrain'] && ($n = self::ua_in(self::$AI_TRAIN, $ua))) self::deny('AI scraper', $n);
    if ($s['aiAssist'] && ($n = self::ua_in(self::$AI_ASSIST, $ua))) self::deny('AI assistant', $n);
    if ($s['xmlrpcOff'] && ($script === 'xmlrpc.php' || (defined('XMLRPC_REQUEST') && XMLRPC_REQUEST)) && apply_filters('tj_harden_xmlrpc', true)) self::deny('XML-RPC', 'xmlrpc.php');
    $path = self::path();
    if ($s['aiTrain'] || $s['aiAssist']) {
      // Files that describe the site and its API to AI agents (Elementor "Agent Ready", llms.txt…)
      if (preg_match('~^/(?:llms(?:-full)?\.txt|openapi\.json|ai\.txt|\.well-known/(?:api-catalog|auth\.md|ard\.json|mcp(?:\.json|/.*)?|agent\.json|ai-plugin\.json))$|\.md$~i', $path)) self::deny('AI agent file', $path, 404);
    }
    if ($s['firewall']) {
      $raw = isset($_SERVER['REQUEST_URI']) ? (string) $_SERVER['REQUEST_URI'] : '';
      $dec = rawurldecode(rawurldecode(str_replace('+', ' ', $raw)));
      foreach (self::$FW as $why => $re) {
        if ($why === 'File probing') { if (preg_match($re, $path)) self::deny($why, $path, 404); continue; }
        if (preg_match($re, $dec)) self::deny($why, substr($dec, 0, 160));
      }
    }
  }

  // ------------------------------------------------------------------ robots.txt, headers, AI links
  public static function robots($out, $public) {
    if (!self::on('aiTrain') && !self::on('aiAssist')) return $out;
    // Elementor's "Agent Ready" section invites AI bots in; take it out
    $out = preg_replace('~#\s*BEGIN Elementor Agent Ready.*?#\s*END Elementor Agent Ready[^\n]*\n?~is', '', (string) $out);
    $out = preg_replace('~#\s*BEGIN Elementor Agent Ready.*$~is', '', $out);
    $names = array();
    if (self::on('aiTrain')) $names = array_merge($names, self::$AI_TRAIN, self::$AI_TOKENS);
    if (self::on('aiAssist')) $names = array_merge($names, self::$AI_ASSIST);
    $names = array_unique(array_filter(array_map(function ($n) { return trim(preg_replace('~[^A-Za-z0-9._-].*$~', '', $n)); }, $names)));
    $block = "\n# BEGIN TicketJunkies: no AI bots\n";
    foreach ($names as $n) $block .= 'User-agent: ' . $n . "\n";
    $block .= "Disallow: /\n# END TicketJunkies: no AI bots\n";
    return rtrim($out) . "\n" . $block;
  }
  public static function headers() {
    if (headers_sent()) return;
    if (function_exists('header_remove')) header_remove('X-Powered-By');
    header('X-Permitted-Cross-Domain-Policies: none');
    if (self::on('aiTrain')) header('X-Robots-Tag: noai, noimageai', false);
  }
  public static function head_meta() {
    if (self::on('aiTrain')) echo "<meta name=\"robots\" content=\"noai, noimageai\" />\n";
  }
  /** Remove the Link headers that advertise llms.txt, API catalogs and markdown copies to AI agents */
  public static function strip_ai_links() {
    if ((!self::on('aiTrain') && !self::on('aiAssist')) || headers_sent()) return;
    if (function_exists('header_remove')) header_remove('X-Powered-By');
    $keep = array(); $changed = false;
    foreach (headers_list() as $h) {
      if (stripos($h, 'Link:') !== 0) continue;
      if (preg_match('~llms|api-catalog|service-doc|service-desc|rel="?ard|openapi|text/markdown~i', $h)) { $changed = true; continue; }
      $keep[] = $h;
    }
    if (!$changed) return;
    header_remove('Link');
    foreach ($keep as $h) header($h, false);
  }

  // ------------------------------------------------------------------ speed
  public static function scripts() {
    if (is_admin()) return;
    $wp = wp_scripts();
    // Elementor's script that exposes site tools to AI browser agents
    if (self::on('aiTrain') || self::on('aiAssist')) {
      foreach ($wp->registered as $h => $d) if (!empty($d->src) && strpos((string) $d->src, 'agents-webmcp') !== false) { wp_dequeue_script($h); }
    }
    // Shop scripts only on shop pages (cart, checkout, my account, products)
    if (self::on('trimScripts') && function_exists('is_woocommerce')) {
      $shop = is_woocommerce() || is_cart() || is_checkout() || is_account_page();
      if (!$shop) foreach (array('wc-add-to-cart', 'woocommerce', 'jquery-blockui', 'wc-jquery-blockui', 'js-cookie', 'wc-js-cookie') as $h) wp_dequeue_script($h);
    }
  }
  /** jQuery Migrate only helps very old plugins; the site's pages don't need it */
  public static function no_migrate($scripts) {
    if (is_admin() || !self::on('trimScripts') || !isset($scripts->registered['jquery'])) return;
    if (isset($_GET['elementor-preview']) || isset($_GET['elementor_library'])) return;
    $scripts->registered['jquery']->deps = array_values(array_diff($scripts->registered['jquery']->deps, array('jquery-migrate')));
  }
  public static function hints($urls, $type) {
    if (!self::on('trimScripts')) return $urls;
    if ($type === 'preconnect') {
      $urls[] = array('href' => 'https://fonts.googleapis.com');
      $urls[] = array('href' => 'https://fonts.gstatic.com', 'crossorigin');
    }
    if ($type === 'dns-prefetch') { $urls[] = 'https://unpkg.com'; $urls[] = 'https://tile.openstreetmap.org'; }
    return $urls;
  }
  /** WordPress 6.8+: load the next page as soon as the visitor points at a link (moderate) instead of on click */
  public static function speculation($c) {
    if (!self::on('prefetch')) return $c;
    return array('mode' => 'prefetch', 'eagerness' => 'moderate');
  }
  public static function speculation_exclude($paths) {
    $paths = is_array($paths) ? $paths : array();
    foreach (array('/cart/*', '/checkout/*', '/my-account/*', '/*add-to-cart=*', '/*logout*', '/wp-login.php*') as $p) $paths[] = $p;
    if (function_exists('wc_get_page_permalink')) foreach (array('cart', 'checkout', 'myaccount') as $k) {
      $p = (string) wp_parse_url(wc_get_page_permalink($k), PHP_URL_PATH);
      if ($p !== '' && $p !== '/') $paths[] = rtrim($p, '/') . '/*';
    }
    return array_values(array_unique($paths));
  }
  /** Older WordPress (before 6.8) has no built-in rules: add the same prefetch rules */
  public static function speculation_fallback() {
    if (!self::on('prefetch') || is_admin() || function_exists('wp_get_speculation_rules_configuration')) return;
    $not = array_merge(array('/wp-admin/*', '/wp-*.php*'), self::speculation_exclude(array()));
    $rules = array('prefetch' => array(array('source' => 'document', 'where' => array('and' => array(
      array('href_matches' => '/*'), array('not' => array('href_matches' => $not)),
      array('not' => array('selector_matches' => 'a[rel~="nofollow"], a[target="_blank"], [download]')),
    )), 'eagerness' => 'moderate')));
    echo '<script type="speculationrules">' . wp_json_encode($rules, JSON_UNESCAPED_SLASHES) . "</script>\n";
  }

  // ------------------------------------------------------------------ wp-login.php protection
  private static function login_guard() {
    $key = function () { return md5('tjlg' . TJ_Protect::ip()); };
    // after the password check: a locked address can't log in even with the right password
    add_filter('authenticate', function ($user, $username) use ($key) {
      if ($username === '' || $username === null) return $user;
      $until = (int) get_transient('tj_lg_lock_' . $key());
      if ($until > time()) return new WP_Error('tj_locked', sprintf('Too many wrong log-in attempts. Please wait %d minute(s) and try again.', max(1, (int) ceil(($until - time()) / 60))));
      // the same message for a wrong name and a wrong password, so bots can't find out which accounts exist
      if (is_wp_error($user) && in_array($user->get_error_code(), array('invalid_username', 'invalid_email', 'incorrect_password'), true)) {
        return new WP_Error('tj_bad_login', 'The log-in details are not right. Please check them and try again.');
      }
      return $user;
    }, 99, 2);
    add_action('wp_login_failed', function ($username) use ($key) {
      $sec = class_exists('TJ_Store') ? TJ_Store::settings()['security'] : array('maxAttempts' => 5, 'lockMinutes' => 15);
      $max = max(3, (int) $sec['maxAttempts']); $mins = max(5, (int) $sec['lockMinutes']);
      $k = $key();
      $n = (int) get_transient('tj_lg_n_' . $k) + 1;
      if ($n >= $max) {
        set_transient('tj_lg_lock_' . $k, time() + $mins * 60, $mins * 60);
        delete_transient('tj_lg_n_' . $k);
        TJ_Protect::record('Log-in lockout', 'wp-login.php · ' . substr(sanitize_user((string) $username), 0, 40));
      } else set_transient('tj_lg_n_' . $k, $n, $mins * 60);
    });
    add_action('wp_login', function () use ($key) { delete_transient('tj_lg_n_' . $key()); });
  }

  // ------------------------------------------------------------------ server files (.htaccess)
  private static function htaccess_rules() {
    $deny = "<IfModule mod_authz_core.c>\nRequire all denied\n</IfModule>\n<IfModule !mod_authz_core.c>\nOrder allow,deny\nDeny from all\n</IfModule>";
    $r = array(
      '# Block direct access to WordPress settings, logs, backups and files that show the WordPress version',
      '<FilesMatch "^(wp-config\.php|wp-config-sample\.php|readme\.html|license\.txt|debug\.log|error_log|\.user\.ini|php\.ini|\.htpasswd|\.env.*|composer\.(json|lock))$">',
      $deny, '</FilesMatch>',
      '<FilesMatch "\.(sql|sql\.gz|bak|old|orig|swp|log)$">', $deny, '</FilesMatch>',
    );
    if (self::on('xmlrpcOff') && apply_filters('tj_harden_xmlrpc', true)) { $r[] = '<Files "xmlrpc.php">'; $r[] = $deny; $r[] = '</Files>'; }
    $r[] = '<IfModule mod_alias.c>';
    $r[] = 'RedirectMatch 404 /\.(git|svn|hg|bzr)(/|$)';
    $r[] = '</IfModule>';
    return explode("\n", implode("\n", $r));
  }
  private static function upload_rules() {
    return explode("\n", "# No scripts may run from the uploads folder\n<FilesMatch \"\.(php|php[0-9]|phtml|phar|pl|py|cgi|sh)$\">\n<IfModule mod_authz_core.c>\nRequire all denied\n</IfModule>\n<IfModule !mod_authz_core.c>\nOrder allow,deny\nDeny from all\n</IfModule>\n</FilesMatch>");
  }
  private static function upload_ht() { $u = wp_upload_dir(null, false); return trailingslashit($u['basedir']) . '.htaccess'; }
  /** Write (or remove) the rules, then check the site still opens; if it doesn't, the rules are taken out again. */
  public static function apply_server_files($selftest = true) {
    if (!function_exists('insert_with_markers')) require_once ABSPATH . 'wp-admin/includes/misc.php';
    $sw = isset($_SERVER['SERVER_SOFTWARE']) ? strtolower((string) $_SERVER['SERVER_SOFTWARE']) : '';
    $main = ABSPATH . '.htaccess';
    $on = self::on('serverFiles');
    $status = array('ver' => TJ_VERSION, 'on' => $on, 'ok' => false, 'msg' => '');
    if (!$on) {
      if (file_exists($main) && is_writable($main)) insert_with_markers($main, self::HT_MARK, array());
      if (file_exists(self::upload_ht()) && is_writable(self::upload_ht())) insert_with_markers(self::upload_ht(), self::HT_MARK, array());
      $status['msg'] = 'Off';
      update_option(self::HT_STATUS, $status, false);
      return $status;
    }
    if (strpos($sw, 'nginx') !== false) { $status['msg'] = 'This server (nginx) does not use .htaccess files; ask your host to block these files.'; update_option(self::HT_STATUS, $status, false); return $status; }
    if ((file_exists($main) && !is_writable($main)) || (!file_exists($main) && !is_writable(ABSPATH))) { $status['msg'] = 'The .htaccess file can\'t be changed (no write permission).'; update_option(self::HT_STATUS, $status, false); return $status; }
    $ok1 = insert_with_markers($main, self::HT_MARK, self::htaccess_rules());
    $uh = self::upload_ht();
    $ok2 = (file_exists($uh) ? is_writable($uh) : is_writable(dirname($uh))) ? insert_with_markers($uh, self::HT_MARK, self::upload_rules()) : false;
    if ($selftest && apply_filters('tj_protect_selftest', true)) {
      $r = wp_remote_get(add_query_arg('tj_ht_check', time(), home_url('/robots.txt')), array('timeout' => 12, 'sslverify' => false, 'redirection' => 3));
      $code = is_wp_error($r) ? 0 : (int) wp_remote_retrieve_response_code($r);
      if ($code < 200 || $code >= 500) {
        insert_with_markers($main, self::HT_MARK, array());
        if ($ok2) insert_with_markers($uh, self::HT_MARK, array());
        $status['msg'] = $code ? 'The server did not accept the rules (error ' . $code . '), so they were taken out again. Ask your host to block these files.' : 'The site could not check itself, so the rules were taken out again to be safe.';
        update_option(self::HT_STATUS, $status, false);
        return $status;
      }
    }
    $status['ok'] = (bool) $ok1;
    $status['uploads'] = (bool) $ok2;
    $status['msg'] = $ok1 ? 'Active' : 'Could not write .htaccess';
    update_option(self::HT_STATUS, $status, false);
    return $status;
  }
  /** After a plugin update, write the newest rules once */
  public static function maybe_update_server_files() {
    if (!current_user_can('manage_options') || wp_doing_ajax()) return;
    $st = get_option(self::HT_STATUS);
    if (is_array($st) && isset($st['ver']) && $st['ver'] === TJ_VERSION && isset($st['on']) && $st['on'] === self::on('serverFiles')) return;
    self::apply_server_files(true);
  }

  // ------------------------------------------------------------------ blocked-request log
  public static function record($reason, $detail = '') {
    $log = get_option(self::LOG);
    if (!is_array($log)) $log = array('days' => array(), 'recent' => array());
    $day = wp_date('Y-m-d');
    if (!isset($log['days'][$day])) $log['days'][$day] = array();
    $log['days'][$day][$reason] = (isset($log['days'][$day][$reason]) ? (int) $log['days'][$day][$reason] : 0) + 1;
    krsort($log['days']);
    $log['days'] = array_slice($log['days'], 0, 14, true);
    $ip = self::ip();
    $masked = preg_match('~^(\d+\.\d+\.\d+)\.\d+$~', $ip, $m) ? $m[1] . '.x' : (strpos($ip, ':') !== false ? implode(':', array_slice(explode(':', $ip), 0, 3)) . ':…' : $ip);
    array_unshift($log['recent'], array('t' => time(), 'why' => $reason, 'what' => substr(preg_replace('~[\x00-\x1F\x7F]~', ' ', (string) $detail), 0, 160), 'path' => substr(self::path(), 0, 120), 'ip' => $masked, 'ua' => substr(wp_strip_all_tags(self::ua()), 0, 140)));
    $log['recent'] = array_slice($log['recent'], 0, 50);
    update_option(self::LOG, $log, false);
  }

  // ------------------------------------------------------------------ Admin Panel → Speed & Security
  public static function routes() {
    foreach (array('GET' => 'r_get', 'PUT' => 'r_put') as $method => $fn) {
      register_rest_route('tj/v1', '/admin/protect', array('methods' => $method, 'permission_callback' => '__return_true', 'callback' => function ($req) use ($fn) {
        try {
          $u = TJ_Rest::current_user();
          if (!$u) TJ_Rest::fail(401, 'Please log in first');
          if ($u['role'] !== 'admin') TJ_Rest::fail(403, 'Admins only');
          $body = $req->get_method() === 'PUT' ? $req->get_json_params() : array();
          $res = new WP_REST_Response(call_user_func(array('TJ_Protect', $fn), is_array($body) ? $body : array()), 200);
        }
        catch (TJ_Fail $e) { $res = new WP_REST_Response(array('error' => $e->getMessage()), $e->status); }
        catch (Throwable $e) { error_log('[tj protect] ' . $e->getMessage() . ' @ ' . $e->getFile() . ':' . $e->getLine()); $res = new WP_REST_Response(array('error' => 'Something went wrong'), 500); }
        $res->header('Cache-Control', 'no-store');
        return $res;
      }));
    }
  }
  private static function status() {
    $lsc = defined('LSCWP_V');
    $lsc_on = null;
    if ($lsc) { $v = get_option('litespeed.conf.cache'); $lsc_on = $v === false ? null : (bool) $v; }
    $sw = isset($_SERVER['SERVER_SOFTWARE']) ? (string) $_SERVER['SERVER_SOFTWARE'] : '';
    $ht = get_option(self::HT_STATUS);
    return array(
      'platform' => 'wordpress',
      'server' => $sw,
      'https' => is_ssl() || stripos(home_url('/'), 'https://') === 0,
      'liteSpeedServer' => stripos($sw, 'litespeed') !== false,
      'lscache' => $lsc, 'lscacheOn' => $lsc_on, 'lscacheVersion' => $lsc ? LSCWP_V : null,
      'objectCache' => (bool) wp_using_ext_object_cache(),
      'prefetchBuiltIn' => function_exists('wp_get_speculation_rules_configuration'),
      'serverFiles' => is_array($ht) ? $ht : null,
      'wpVersion' => get_bloginfo('version'), 'php' => PHP_VERSION,
      'loginLimit' => class_exists('TJ_Store') ? TJ_Store::settings()['security'] : null,
    );
  }
  public static function r_get($b) {
    $log = get_option(self::LOG);
    return array('settings' => self::get(), 'status' => self::status(), 'log' => is_array($log) ? $log : array('days' => array(), 'recent' => array()));
  }
  public static function r_put($b) {
    if (!empty($b['clearLog'])) { delete_option(self::LOG); return self::r_get(array()); }
    $in = isset($b['settings']) && is_array($b['settings']) ? $b['settings'] : array();
    $cur = self::get();
    foreach (self::$DEFAULTS as $k => $v) if (array_key_exists($k, $in)) $cur[$k] = (bool) $in[$k];
    $old = self::get();
    update_option(self::OPT, $cur, true);
    self::$cache = null;
    $out = self::r_get(array());
    if ($old['serverFiles'] !== $cur['serverFiles'] || $old['xmlrpcOff'] !== $cur['xmlrpcOff'] || !empty($b['recheck'])) $out['status']['serverFiles'] = self::apply_server_files(true);
    if (class_exists('TJ_Rest')) TJ_Rest::bump_cache();
    do_action('litespeed_purge_all');
    return $out;
  }
}
