<?php
/**
 * Payout requests from organizers: first and last name, email, a government ID file, the amount and a description.
 * Requests are kept in the tj_payouts option. ID files are private: they are saved under
 * wp-content/uploads/tj-private/ with random names (web access blocked) and only admins can open them.
 */
if (!defined('ABSPATH')) exit;

class TJ_Payouts {
  const OPT = 'tj_payouts';
  const MAX_BYTES = 5242880;
  public static $STATUS = array('pending', 'paid', 'declined');
  public static $TYPES = array('pdf' => 'application/pdf', 'jpg' => 'image/jpeg', 'png' => 'image/png', 'webp' => 'image/webp', 'heic' => 'image/heic');

  public static function init() { add_action('rest_api_init', array(__CLASS__, 'routes')); }

  public static function routes() {
    $r = function ($method, $path, $fn) {
      register_rest_route('tj/v1', $path, array('methods' => $method, 'permission_callback' => '__return_true', 'callback' => function ($req) use ($fn) {
        $body = in_array($req->get_method(), array('POST', 'PUT'), true) ? $req->get_json_params() : array();
        try { $res = new WP_REST_Response(call_user_func(array('TJ_Payouts', $fn), $req, is_array($body) ? $body : array()), 200); }
        catch (TJ_Fail $e) { $res = new WP_REST_Response(array('error' => $e->getMessage()), $e->status); }
        catch (Throwable $e) { error_log('[tj payouts] ' . $e->getMessage() . ' @ ' . $e->getFile() . ':' . $e->getLine()); $res = new WP_REST_Response(array('error' => 'Something went wrong'), 500); }
        $res->header('Cache-Control', 'no-store');
        return $res;
      }));
    };
    $r('GET', '/payouts', 'r_mine');
    $r('POST', '/payouts', 'r_create');
    $r('GET', '/admin/payouts', 'r_admin_list');
    $r('POST', '/admin/payouts/(?P<id>[A-Za-z0-9_-]+)/status', 'r_admin_status');
    $r('GET', '/admin/payouts/(?P<id>[A-Za-z0-9_-]+)/file', 'r_admin_file');
  }

  // ---------- helpers ----------
  private static function all() { $v = get_option(self::OPT, array()); return is_array($v) ? $v : array(); }
  private static function save($list) { update_option(self::OPT, array_values($list), false); }
  private static function user($admin = false) {
    $u = TJ_Rest::current_user();
    if (!$u) TJ_Rest::fail(401, 'Please log in first');
    if ($admin ? $u['role'] !== 'admin' : ($u['role'] !== 'organizer' && $u['role'] !== 'admin')) TJ_Rest::fail(403, $admin ? 'Admins only' : 'Only organizer accounts can do this');
    return $u;
  }
  private static function text($v, $name, $max, $required = false) {
    $s = is_scalar($v) ? trim(wp_strip_all_tags((string) $v)) : '';
    if ($required && $s === '') TJ_Rest::fail(400, $name . ' is required');
    if ((function_exists('mb_strlen') ? mb_strlen($s) : strlen($s)) > $max) TJ_Rest::fail(400, $name . ' must be ' . $max . ' characters or less');
    return $s;
  }
  /** Private folder for ID files (blocked from the web). */
  public static function dir() {
    $up = wp_upload_dir();
    $d = trailingslashit($up['basedir']) . 'tj-private';
    if (!is_dir($d)) wp_mkdir_p($d);
    if (!file_exists($d . '/.htaccess')) @file_put_contents($d . '/.htaccess', "# TicketJunkies private files (government IDs). Never served directly.\n<IfModule mod_authz_core.c>\nRequire all denied\n</IfModule>\n<IfModule !mod_authz_core.c>\nOrder allow,deny\nDeny from all\n</IfModule>\n");
    if (!file_exists($d . '/index.php')) @file_put_contents($d . '/index.php', "<?php\n// Silence is golden.\n");
    return $d;
  }
  private static function kind($buf) {
    if (strncmp($buf, '%PDF-', 5) === 0) return 'pdf';
    if (strlen($buf) > 3 && substr($buf, 0, 3) === "\xFF\xD8\xFF") return 'jpg';
    if (strlen($buf) > 8 && substr($buf, 0, 8) === "\x89PNG\r\n\x1A\n") return 'png';
    if (strlen($buf) > 12 && substr($buf, 0, 4) === 'RIFF' && substr($buf, 8, 4) === 'WEBP') return 'webp';
    if (strlen($buf) > 12 && substr($buf, 4, 4) === 'ftyp' && in_array(substr($buf, 8, 4), array('heic', 'heix', 'hevc', 'hevx', 'heim', 'heis', 'mif1', 'msf1', 'heif'), true)) return 'heic';
    return null;
  }
  private static function view($p) {
    return array('id' => $p['id'], 'firstName' => $p['firstName'], 'lastName' => $p['lastName'], 'email' => $p['email'], 'amount' => (float) $p['amount'],
      'description' => (string) (isset($p['description']) ? $p['description'] : ''), 'extra' => isset($p['extra']) && is_array($p['extra']) ? $p['extra'] : array(), 'status' => $p['status'], 'createdAt' => $p['createdAt'],
      'updatedAt' => isset($p['updatedAt']) ? $p['updatedAt'] : null, 'idFileName' => isset($p['idFile']['name']) ? $p['idFile']['name'] : '');
  }
  private static function newest(&$list) { usort($list, function ($a, $b) { return strcmp((string) $b['createdAt'], (string) $a['createdAt']); }); }

  // ---------- organizers ----------
  public static function r_mine($req) {
    $u = self::user();
    $out = array();
    foreach (self::all() as $p) if ((int) $p['userId'] === (int) $u['id']) $out[] = $p;
    self::newest($out);
    return array('payouts' => array_map(array(__CLASS__, 'view'), $out));
  }
  public static function r_create($req, $b) {
    $u = self::user();
    $key = 'tj_payout_rl_' . $u['id'];
    $hits = (int) get_transient($key);
    if ($hits >= 10) TJ_Rest::fail(429, 'Too many payout requests. Please try again later.');
    $F = TJ_Forms::check('payout', $b);
    $first = $F['shown']('firstName') ? self::text(isset($b['firstName']) ? $b['firstName'] : '', $F['label']('firstName'), 60, $F['need']('firstName')) : '';
    $last = $F['shown']('lastName') ? self::text(isset($b['lastName']) ? $b['lastName'] : '', $F['label']('lastName'), 60, $F['need']('lastName')) : '';
    $email = strtolower(self::text(isset($b['email']) ? $b['email'] : '', $F['label']('email'), 160, true));
    if (!is_email($email)) TJ_Rest::fail(400, 'Enter a valid email address');
    $raw = isset($b['amount']) ? $b['amount'] : '';
    $amount = is_numeric($raw) ? round((float) $raw, 2) : 0;
    if ($amount <= 0) TJ_Rest::fail(400, 'Enter the ' . strtolower($F['label']('amount')));
    if ($amount > 1000000) TJ_Rest::fail(400, 'The payout amount is too large');
    $desc = $F['shown']('description') && isset($b['description']) && is_scalar($b['description']) ? trim(sanitize_textarea_field((string) $b['description'])) : '';
    if ($desc === '' && $F['need']('description')) TJ_Rest::fail(400, $F['label']('description') . ' is required');
    if ((function_exists('mb_strlen') ? mb_strlen($desc) : strlen($desc)) > 1000) TJ_Rest::fail(400, $F['label']('description') . ' must be 1000 characters or less');
    $f = $F['shown']('idFile') && isset($b['idFile']) && is_array($b['idFile']) ? $b['idFile'] : array();
    $idFile = null;
    if ($f || $F['need']('idFile')) {
      $data = isset($f['dataUrl']) && is_string($f['dataUrl']) ? $f['dataUrl'] : '';
      $what = strtolower($F['label']('idFile'));
      if (!preg_match('~^data:[\w/+.-]*;base64,([A-Za-z0-9+/=]+)$~', $data, $m)) TJ_Rest::fail(400, 'Upload a copy of your ' . $what);
      $buf = base64_decode($m[1], true);
      if ($buf === false || $buf === '') TJ_Rest::fail(400, 'Upload a copy of your ' . $what);
      if (strlen($buf) > self::MAX_BYTES) TJ_Rest::fail(413, 'The file must be 5MB or smaller');
      $kind = self::kind($buf);
      if (!$kind) TJ_Rest::fail(400, 'Upload the file as a PDF, JPG, PNG, WEBP or HEIC');
      $stored = bin2hex(random_bytes(16)) . '.' . $kind;
      if (@file_put_contents(self::dir() . '/' . $stored, $buf) === false) TJ_Rest::fail(500, 'Could not save the file. Please try again.');
      $name = isset($f['name']) && is_string($f['name']) ? trim(substr(preg_replace('/[^\w .()-]/', '_', $f['name']), 0, 120)) : '';
      if ($name === '') $name = 'government-id.' . $kind;
      $idFile = array('stored' => $stored, 'name' => $name, 'kind' => $kind, 'size' => strlen($buf));
    }
    $p = array('id' => TJ_Store::new_id('pay'), 'userId' => (int) $u['id'], 'organization' => $u['organization'] ? $u['organization'] : $u['name'],
      'firstName' => $first, 'lastName' => $last, 'email' => $email, 'amount' => $amount, 'description' => $desc, 'extra' => $F['extras'],
      'idFile' => $idFile, 'status' => 'pending', 'createdAt' => TJ_Store::now_iso());
    $all = self::all(); $all[] = $p; self::save($all);
    set_transient($key, $hits + 1, HOUR_IN_SECONDS);
    if (method_exists('TJ_Notify', 'payout_requested')) TJ_Notify::payout_requested($p);
    return array('payout' => self::view($p));
  }

  // ---------- admins ----------
  public static function r_admin_list($req) {
    self::user(true);
    $st = (string) $req->get_param('status');
    $out = array();
    foreach (self::all() as $p) if ($st === '' || $p['status'] === $st) $out[] = $p;
    self::newest($out);
    return array('payouts' => array_map(function ($p) { return array_merge(self::view($p), array('organization' => (string) $p['organization'], 'userId' => (int) $p['userId'])); }, $out));
  }
  public static function r_admin_status($req, $b) {
    self::user(true);
    $st = isset($b['status']) ? (string) $b['status'] : '';
    if (!in_array($st, self::$STATUS, true)) TJ_Rest::fail(400, 'Pick a status');
    $all = self::all();
    foreach ($all as $k => $p) if ($p['id'] === $req['id']) {
      $all[$k]['status'] = $st; $all[$k]['updatedAt'] = TJ_Store::now_iso();
      self::save($all);
      return array('payout' => self::view($all[$k]));
    }
    TJ_Rest::fail(404, 'Payout request not found');
  }
  public static function r_admin_file($req) {
    self::user(true);
    foreach (self::all() as $p) if ($p['id'] === $req['id'] && !empty($p['idFile']['stored'])) {
      $file = self::dir() . '/' . basename($p['idFile']['stored']);
      if (!is_file($file)) break;
      $kind = $p['idFile']['kind'];
      nocache_headers();
      header('Content-Type: ' . (isset(self::$TYPES[$kind]) ? self::$TYPES[$kind] : 'application/octet-stream'));
      header('Content-Length: ' . filesize($file));
      header('Content-Disposition: inline; filename="' . str_replace(array('"', '\\'), '', $p['idFile']['name']) . '"');
      header('X-Content-Type-Options: nosniff');
      readfile($file);
      exit;
    }
    TJ_Rest::fail(404, 'File not found');
  }
}
