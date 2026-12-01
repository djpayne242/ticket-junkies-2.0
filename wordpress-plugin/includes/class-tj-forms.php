<?php
/**
 * Editable forms (Admin Panel → Forms): payout request, contact organizer, new organizer and the Contact Us page.
 * The admin can rename fields, make them required/optional, hide them, set half/full width, reorder them and
 * add their own fields and section headings. Saved in tj_settings['forms']; fields marked lock always stay shown and required.
 */
if (!defined('ABSPATH')) exit;

class TJ_Forms {
  private static $defs = null;
  public static $CUSTOM_TYPES = array('text', 'textarea', 'email', 'tel', 'number', 'date', 'select', 'checkbox');

  public static function init() { add_action('rest_api_init', array(__CLASS__, 'routes')); }

  public static function defs() {
    if (self::$defs === null) {
      self::$defs = json_decode('{"payout":{"name":"Payout request","where":"Organizer Dashboard → Request a payout","link":"#/payouts","title":"Request a payout","intro":"Fill in the form and we\'ll review your request. Fields marked * are required.","button":"Send payout request","fields":[{"k":"firstName","type":"text","label":"First name","width":"half","required":true,"max":60},{"k":"lastName","type":"text","label":"Last name","width":"half","required":true,"max":60},{"k":"email","type":"email","label":"Email address","width":"full","required":true,"lock":true,"max":160},{"k":"idFile","type":"file","label":"Government ID","width":"full","required":true,"help":"Passport, driver\'s licence or national ID card. PDF, JPG, PNG, WEBP or HEIC, up to 5MB. Only TicketJunkies admins can see it."},{"k":"amount","type":"number","label":"Payout amount","width":"full","required":true,"lock":true,"placeholder":"0.00"},{"k":"description","type":"textarea","label":"Description","width":"full","required":false,"max":1000}]},"contactOrganizer":{"name":"Contact organizer","where":"Event page → Organizers → Contact organizer","title":"Contact organizer","intro":"Have a question or concern about this event? Send the organizer a message and they\'ll reply to your email.","button":"Send message","fields":[{"k":"name","type":"text","label":"Your name","width":"half","required":true,"max":100},{"k":"email","type":"email","label":"Your email","width":"half","required":true,"lock":true,"max":160},{"k":"phone","type":"tel","label":"Phone","width":"full","required":false,"max":30},{"k":"message","type":"textarea","label":"Message","width":"full","required":true,"lock":true,"max":2000,"placeholder":"Write your question or concern…"}]},"newOrganizer":{"name":"New organizer","where":"Create event form → + Create new organizer","link":"#/create","title":"New organizer","intro":"","button":"Save organizer","fields":[{"k":"firstName","type":"text","label":"First name","width":"half","required":true,"lock":true,"max":50},{"k":"lastName","type":"text","label":"Last name","width":"half","required":true,"lock":true,"max":50},{"k":"phone","type":"tel","label":"Phone number","width":"half","required":true,"max":30,"placeholder":"242-555-1234"},{"k":"email","type":"email","label":"Email address","width":"half","required":true,"max":160},{"k":"logoUrl","type":"logo","label":"Logo","width":"full","required":true,"help":"PNG, JPG or WEBP, up to 5MB. Square logos look best."},{"k":"description","type":"textarea","label":"Description","width":"full","required":true,"max":600,"placeholder":"A sentence or two about this organizer"}]},"contactUs":{"name":"Contact Us page","where":"Contact Us page","title":"","intro":"","button":"Send message","fields":[{"k":"name","type":"text","label":"Your name","width":"half","required":true,"max":80},{"k":"email","type":"email","label":"Email","width":"half","required":true,"lock":true,"max":160},{"k":"phone","type":"tel","label":"Mobile number","width":"half","required":false,"max":30},{"k":"topic","type":"select","label":"What\'s it about?","width":"half","required":true,"options":["General question","Buying tickets","My tickets or order","Refunds","Selling tickets (organizers)","Partnerships & sponsorship","Media & press","Website problem"]},{"k":"order","type":"text","label":"Order or ticket number","width":"full","required":false,"max":60,"placeholder":"e.g. TJ-1A2B3C4D","help":"Shown when the topic is \\"My tickets or order\\" or \\"Refunds\\"."},{"k":"message","type":"textarea","label":"Message","width":"full","required":true,"lock":true,"max":5000,"placeholder":"How can we help?"}]}}', true);
      if (isset(self::$defs['contactUs']) && class_exists('TJ_Pages')) self::$defs['contactUs']['link'] = TJ_Pages::url('contact');
    }
    return self::$defs;
  }
  private static function s($v, $max) {
    $v = is_scalar($v) ? trim(preg_replace('/[\x00-\x1F\x7F]/u', ' ', wp_strip_all_tags((string) $v))) : '';
    return function_exists('mb_substr') ? mb_substr($v, 0, $max) : substr($v, 0, $max);
  }
  private static function find($fields, $k) { foreach ($fields as $f) if ($f['k'] === $k) return $f; return null; }

  /** A form's fields as shown on the site: the defaults, with the admin's changes and added fields/sections. */
  public static function config($key) {
    $defs = self::defs();
    if (!isset($defs[$key])) return null;
    $def = $defs[$key];
    $all = TJ_Store::settings();
    $saved = isset($all['forms'][$key]) && is_array($all['forms'][$key]) ? $all['forms'][$key] : array();
    $core = function ($f, $s = array()) {
      $o = array_merge($f, array('core' => true, 'lock' => !empty($f['lock'])));
      if (!empty($s['label'])) $o['label'] = $s['label'];
      foreach (array('placeholder', 'help') as $k) if (isset($s[$k]) && is_string($s[$k])) $o[$k] = $s[$k];
      if (isset($s['width']) && in_array($s['width'], array('full', 'half'), true)) $o['width'] = $s['width'];
      if (empty($f['lock'])) { if (isset($s['required'])) $o['required'] = (bool) $s['required']; $o['hidden'] = !empty($s['hidden']); }
      else { $o['required'] = true; $o['hidden'] = false; }
      if ($f['type'] === 'select' && !empty($s['options']) && is_array($s['options'])) $o['options'] = array_values($s['options']);
      return $o;
    };
    if (isset($saved['fields']) && is_array($saved['fields'])) {
      $fields = array();
      foreach ($saved['fields'] as $x) {
        $k = isset($x['k']) ? (string) $x['k'] : '';
        $f = self::find($def['fields'], $k);
        if ($f) $fields[] = $core($f, $x);
        elseif (preg_match('/^[cs]_[a-z0-9]{4,16}$/', $k)) $fields[] = array_merge($x, array('core' => false, 'lock' => false));
      }
      foreach ($def['fields'] as $i => $f) if (!self::find($fields, $f['k'])) array_splice($fields, min($i, count($fields)), 0, array($core($f)));
    } else {
      $fields = array_map(function ($f) use ($core) { return $core($f); }, $def['fields']);
    }
    return array('key' => $key, 'name' => $def['name'], 'where' => $def['where'], 'link' => isset($def['link']) ? $def['link'] : '',
      'title' => !empty($saved['title']) ? $saved['title'] : $def['title'], 'intro' => isset($saved['intro']) && is_string($saved['intro']) ? $saved['intro'] : $def['intro'],
      'button' => !empty($saved['button']) ? $saved['button'] : $def['button'], 'fields' => array_values($fields));
  }
  public static function all_public() { $o = array(); foreach (array_keys(self::defs()) as $k) $o[$k] = self::config($k); return $o; }

  public static function clean($key, $b) {
    $defs = self::defs(); $def = $defs[$key];
    $out = array('title' => self::s(isset($b['title']) ? $b['title'] : '', 80), 'intro' => self::s(isset($b['intro']) ? $b['intro'] : '', 500), 'button' => self::s(isset($b['button']) ? $b['button'] : '', 40), 'fields' => array());
    $list = isset($b['fields']) && is_array($b['fields']) ? $b['fields'] : array();
    if (count($list) > 40) TJ_Rest::fail(400, 'A form can have at most 40 fields and sections');
    $seen = array();
    $opts = function ($x) { $o = array(); foreach ((isset($x['options']) && is_array($x['options']) ? $x['options'] : array()) as $v) { $v = self::s($v, 80); if ($v !== '' && !in_array($v, $o, true)) $o[] = $v; } return array_slice($o, 0, 30); };
    foreach ($list as $x) {
      if (!is_array($x)) continue;
      $k = isset($x['k']) ? (string) $x['k'] : '';
      if (isset($seen[$k])) continue;
      $f = self::find($def['fields'], $k);
      $custom = (bool) preg_match('/^c_[a-z0-9]{4,16}$/', $k); $section = (bool) preg_match('/^s_[a-z0-9]{4,16}$/', $k);
      if (!$f && !$custom && !$section) continue;
      $seen[$k] = true;
      if ($section) { $out['fields'][] = array('k' => $k, 'type' => 'section', 'label' => self::s(isset($x['label']) ? $x['label'] : '', 100), 'help' => self::s(isset($x['help']) ? $x['help'] : '', 300)); continue; }
      $item = array('k' => $k, 'label' => self::s(isset($x['label']) ? $x['label'] : '', 80), 'placeholder' => self::s(isset($x['placeholder']) ? $x['placeholder'] : '', 120),
        'help' => self::s(isset($x['help']) ? $x['help'] : '', 300), 'width' => (isset($x['width']) && $x['width'] === 'half') ? 'half' : 'full',
        'required' => !empty($x['required']), 'hidden' => !empty($x['hidden']));
      if ($f) { if ($f['type'] === 'select') { $o = $opts($x); if ($o) $item['options'] = $o; } }
      else {
        $item['type'] = isset($x['type']) && in_array($x['type'], self::$CUSTOM_TYPES, true) ? $x['type'] : 'text';
        if ($item['label'] === '') TJ_Rest::fail(400, 'Every field you add needs a label');
        if ($item['type'] === 'select') { $item['options'] = $opts($x); if (!$item['options']) TJ_Rest::fail(400, 'Add at least one choice for "' . $item['label'] . '"'); }
      }
      $out['fields'][] = $item;
    }
    return $out;
  }

  /** Checks a submission. Returns array(shown => fn, need => fn, label => fn, extras => [[label, value], …]); throws TJ_Fail on bad input. */
  public static function check($key, $body) {
    $cfg = self::config($key);
    $by = array(); foreach ($cfg['fields'] as $f) $by[$f['k']] = $f;
    $shown = function ($k) use ($by) { return isset($by[$k]) && empty($by[$k]['hidden']); };
    $need = function ($k) use ($by, $shown) { return $shown($k) && !empty($by[$k]['required']); };
    $label = function ($k) use ($by) { return isset($by[$k]['label']) && $by[$k]['label'] !== '' ? $by[$k]['label'] : $k; };
    $extra = isset($body['extra']) && is_array($body['extra']) ? $body['extra'] : array();
    $extras = array();
    foreach ($cfg['fields'] as $f) {
      if (!empty($f['core']) || $f['type'] === 'section' || !empty($f['hidden'])) continue;
      $raw = isset($extra[$f['k']]) ? $extra[$f['k']] : '';
      if ($f['type'] === 'checkbox') $v = ($raw === true || $raw === 'on' || $raw === 'true' || $raw === 'yes') ? 'Yes' : '';
      else $v = self::s($raw, $f['type'] === 'textarea' ? 2000 : 500);
      if ($v === '') { if (!empty($f['required'])) TJ_Rest::fail(400, $f['type'] === 'checkbox' ? 'Please tick "' . $f['label'] . '"' : $f['label'] . ' is required'); continue; }
      if ($f['type'] === 'email' && !is_email($v)) TJ_Rest::fail(400, $f['label'] . ': enter a valid email address');
      if ($f['type'] === 'number' && !is_numeric($v)) TJ_Rest::fail(400, $f['label'] . ': enter a number');
      if ($f['type'] === 'date' && !preg_match('/^\d{4}-\d{2}-\d{2}$/', $v)) TJ_Rest::fail(400, $f['label'] . ': pick a date');
      if ($f['type'] === 'select' && !in_array($v, isset($f['options']) ? $f['options'] : array(), true)) TJ_Rest::fail(400, $f['label'] . ': pick one of the choices');
      $extras[] = array($f['label'], $v);
    }
    return array('cfg' => $cfg, 'shown' => $shown, 'need' => $need, 'label' => $label, 'extras' => $extras);
  }

  // ---------- admin API ----------
  public static function routes() {
    $r = function ($method, $fn) {
      register_rest_route('tj/v1', '/admin/forms', array('methods' => $method, 'permission_callback' => '__return_true', 'callback' => function ($req) use ($fn) {
        try {
          $u = TJ_Rest::current_user();
          if (!$u) TJ_Rest::fail(401, 'Please log in first');
          if ($u['role'] !== 'admin') TJ_Rest::fail(403, 'Admins only');
          $body = $req->get_method() === 'PUT' ? $req->get_json_params() : array();
          $res = new WP_REST_Response(call_user_func(array('TJ_Forms', $fn), is_array($body) ? $body : array()), 200);
        }
        catch (TJ_Fail $e) { $res = new WP_REST_Response(array('error' => $e->getMessage()), $e->status); }
        catch (Throwable $e) { error_log('[tj forms] ' . $e->getMessage() . ' @ ' . $e->getFile() . ':' . $e->getLine()); $res = new WP_REST_Response(array('error' => 'Something went wrong'), 500); }
        $res->header('Cache-Control', 'no-store');
        return $res;
      }));
    };
    $r('GET', 'r_get');
    $r('PUT', 'r_put');
  }
  public static function r_get($b) { return array('forms' => self::all_public(), 'types' => self::$CUSTOM_TYPES); }
  public static function r_put($b) {
    $key = isset($b['key']) ? (string) $b['key'] : '';
    $defs = self::defs();
    if (!isset($defs[$key])) TJ_Rest::fail(404, 'Form not found');
    $s = TJ_Store::settings();
    $forms = isset($s['forms']) && is_array($s['forms']) ? $s['forms'] : array();
    if (!empty($b['reset'])) unset($forms[$key]);
    else $forms[$key] = self::clean($key, isset($b['form']) && is_array($b['form']) ? $b['form'] : array());
    $s['forms'] = $forms;
    TJ_Store::save_settings($s);
    do_action('litespeed_purge_all');
    return array('form' => self::config($key), 'forms' => self::all_public());
  }

  // ---------- Contact Us page form (rendered by PHP) ----------
  public static function contact_fields_html($values) {
    $cfg = self::config('contactUs');
    $out = ''; $pair = array();
    $flush = function () use (&$out, &$pair) { if ($pair) $out .= '<div class="tj-contact-row">' . implode('', $pair) . '</div>'; $pair = array(); };
    foreach ($cfg['fields'] as $f) {
      if (!empty($f['hidden'])) continue;
      if ($f['type'] === 'section') { $flush(); $out .= '<div class="tj-contact-sec">' . ($f['label'] !== '' ? '<h3>' . esc_html($f['label']) . '</h3>' : '') . (!empty($f['help']) ? '<p>' . esc_html($f['help']) . '</p>' : '') . '</div>'; continue; }
      $h = self::contact_field_html($f, isset($values[$f['k']]) ? $values[$f['k']] : '');
      if ($f['width'] === 'half' && $f['k'] !== 'order') { $pair[] = $h; if (count($pair) === 2) $flush(); } else { $flush(); $out .= $h; }
    }
    $flush();
    return $out;
  }
  private static function contact_field_html($f, $val) {
    $core = !empty($f['core']);
    $name = $core ? $f['k'] : 'x_' . $f['k'];
    $attr = ' name="' . esc_attr($name) . '"' . ($core ? '' : ' data-x="' . esc_attr($f['k']) . '"') . (!empty($f['required']) ? ' data-req="' . esc_attr($f['label']) . '"' : '');
    $ph = !empty($f['placeholder']) ? ' placeholder="' . esc_attr($f['placeholder']) . '"' : '';
    $max = ' maxlength="' . (int) (isset($f['max']) ? $f['max'] : ($f['type'] === 'textarea' ? 2000 : 500)) . '"';
    $opt = empty($f['required']) ? ' <span>(optional)</span>' : '';
    $help = !empty($f['help']) && $f['k'] !== 'order' ? '<small class="tj-contact-help">' . esc_html($f['help']) . '</small>' : '';
    if ($f['type'] === 'checkbox') return '<label class="tj-contact-check"><input type="checkbox"' . $attr . ' /> ' . esc_html($f['label']) . '</label>' . $help;
    if ($f['type'] === 'textarea') $in = '<textarea' . $attr . ' rows="' . ($f['k'] === 'message' ? 6 : 3) . '"' . $max . $ph . '>' . esc_textarea($val) . '</textarea>';
    elseif ($f['type'] === 'select') {
      $in = '<select' . $attr . '>' . (empty($f['required']) || !$core ? '<option value="">— Choose —</option>' : '');
      foreach ((isset($f['options']) ? $f['options'] : array()) as $o) $in .= '<option>' . esc_html($o) . '</option>';
      $in .= '</select>';
    } else {
      $type = array('email' => 'email', 'tel' => 'tel', 'date' => 'date', 'number' => 'number');
      $in = '<input type="' . (isset($type[$f['type']]) ? $type[$f['type']] : 'text') . '"' . $attr . $max . $ph . ' value="' . esc_attr($val) . '"' . ($f['type'] === 'email' ? ' autocomplete="email"' : ($f['type'] === 'tel' ? ' autocomplete="tel"' : ($f['k'] === 'name' ? ' autocomplete="name"' : ''))) . ' />';
    }
    $cls = $f['k'] === 'order' ? ' class="tj-contact-order" hidden' : '';
    return '<label' . $cls . '>' . esc_html($f['label']) . $opt . $in . $help . '</label>';
  }
}
