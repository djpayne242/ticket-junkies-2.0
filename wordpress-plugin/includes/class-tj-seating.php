<?php
/**
 * Assigned seating for events: the organizer's seating chart (sections of seats) and which seats are taken.
 * A chart is a list of sections. Each section is linked to one ticket type (or to all of them) and is laid out as
 *   count:  just a number of seats (Seat 1, Seat 2 …)
 *   rows:   rows × seats per row (Row A Seat 1 …)
 *   tables: tables × seats per table (Table 1 Seat 1 …)
 * Every seat has a fixed id "<sectionId>.<key>" (key s3, r2c5 or t4s2) and a printed label such as
 * "VIP Lounge · Table 4 · Seat 2". Organizers can rename rows, tables and single seats.
 * Each ticket type has an "Assigned seat" switch (tier seated, on unless it is false). Ticket types with it off are general
 * admission: they never get a seat, can't be linked to a section and are shown as the "General admission" area on the map.
 * Same rules as seating.mjs in the stand-alone site, and the seat map in assets/tj-app.js.
 */
if (!defined('ABSPATH')) exit;

class TJ_Seating {
  const MAX_SECTIONS = 40, MAX_COUNT = 2000, MAX_ROWS = 80, MAX_COLS = 80, MAX_TABLES = 150, MAX_PER_TABLE = 20, MAX_TOTAL = 5000, MAX_NAME = 40, MAX_POLY = 80, MAX_OBJECTS = 60;
  // the seat map is drawn on a 1000 × 625 board (16:10)
  const MAP_W = 1000, MAP_H = 625;
  public static $FORMS = array('rect', 'arc', 'circle', 'diamond', 'poly');
  public static $OBJECTS = array('stage', 'screen', 'bar', 'dj', 'dance', 'door', 'restroom', 'food', 'label', 'shape', 'ga');

  /** Does this ticket type take a seat? Only on events with a seating chart, and only when its Assigned seat switch is on. */
  public static function tier_seated($ev, $tierId) {
    $seating = self::g($ev, 'seating');
    if (!is_array($seating) || empty($seating['sections'])) return false;
    foreach ((array) self::g($ev, 'tiers', array()) as $t) if ($t['id'] === $tierId) return self::g($t, 'seated') !== false;
    return true;
  }
  /** Tickets of a type that can still be issued anywhere (online, printed, POS): its quantity, and free seats when it takes a seat. */
  public static function avail($ev, $t) {
    $left = max(0, (int) $t['quantity'] - (int) $t['sold']);
    if (!self::tier_seated($ev, $t['id'])) return $left;
    $caps = self::caps($ev);
    return $caps !== null && isset($caps[$t['id']]) ? min($left, $caps[$t['id']]) : $left;
  }
  public static $OBJ_SHAPES = array('rect', 'round', 'diamond', 'arc');
  public static $LAYOUTS = array('count', 'rows', 'tables');
  public static $LOOKS = array('chair', 'lounge', 'stool', 'accessible');
  public static $SHAPES = array('round', 'square', 'long');

  public static function row_letter($i) {
    $s = '';
    for ($n = (int) $i; $n > 0; $n = (int) floor(($n - 1) / 26)) $s = chr(65 + (($n - 1) % 26)) . $s;
    return $s;
  }
  private static function clip($v, $max) {
    $s = is_scalar($v) ? trim(preg_replace('/\s+/u', ' ', (string) $v)) : '';
    return function_exists('mb_substr') ? mb_substr($s, 0, $max) : substr($s, 0, $max);
  }
  private static function g($a, $k, $d = null) { return is_array($a) && array_key_exists($k, $a) ? $a[$k] : $d; }
  /** Seats in one row (rows can be shorter than the widest row, e.g. curved, round or drawn sections). */
  public static function row_len($sec, $r) { return isset($sec['rowSeats'][$r - 1]) && (int) $sec['rowSeats'][$r - 1] > 0 ? (int) $sec['rowSeats'][$r - 1] : (int) $sec['cols']; }
  /** A number kept inside lo..hi (rounded to $dp decimals); $def when it is not a number. */
  private static function num($v, $lo, $hi, $def, $dp = 0) {
    if ($v === '' || $v === null || !is_numeric($v)) return $def;
    $n = round(min($hi, max($lo, (float) $v)), $dp);
    return $dp ? $n : (int) $n;
  }
  private static function hex($v) { return is_string($v) && preg_match('/^#[0-9a-f]{6}$/i', $v) ? strtolower($v) : ''; }

  /** Every seat of a chart, in "best seat first" order (section order, then row/table order). */
  public static function expand($seating) {
    $out = array();
    if (!is_array($seating) || !isset($seating['sections']) || !is_array($seating['sections'])) return $out;
    foreach ($seating['sections'] as $sec) {
      $names = is_array(self::g($sec, 'seatNames')) ? $sec['seatNames'] : array();
      $tier = (string) self::g($sec, 'tierId', '');
      $blocked = is_array(self::g($sec, 'blocked')) ? array_flip($sec['blocked']) : array();
      $zone = (string) self::g($sec, 'zone', '');
      $push = function ($key, $group, $n) use (&$out, $sec, $names, $tier, $blocked, $zone) {
        if (isset($blocked[$key])) return;   // not for sale (house seats, camera spots …)
        $seatName = isset($names[$key]) && $names[$key] !== '' ? $names[$key] : 'Seat ' . $n;
        $out[] = array('id' => $sec['id'] . '.' . $key, 'sectionId' => $sec['id'], 'tierId' => $tier, 'label' => implode(' · ', array_filter(array($zone, $sec['name'], $group, $seatName), 'strlen')));
      };
      $layout = self::g($sec, 'layout', 'count');
      if ($layout === 'rows') {
        $rn = is_array(self::g($sec, 'rowNames')) ? $sec['rowNames'] : array();
        for ($r = 1; $r <= (int) $sec['rows']; $r++) {
          $row = isset($rn[$r - 1]) && $rn[$r - 1] !== '' ? $rn[$r - 1] : self::row_letter($r);
          for ($c = 1; $c <= self::row_len($sec, $r); $c++) $push('r' . $r . 'c' . $c, 'Row ' . $row, $c);
        }
      } elseif ($layout === 'tables') {
        $tn = is_array(self::g($sec, 'tableNames')) ? $sec['tableNames'] : array();
        for ($t = 1; $t <= (int) $sec['tables']; $t++) {
          $tb = isset($tn[$t - 1]) && $tn[$t - 1] !== '' ? $tn[$t - 1] : 'Table ' . $t;
          for ($s = 1; $s <= (int) $sec['perTable']; $s++) $push('t' . $t . 's' . $s, $tb, $s);
        }
      } else {
        for ($s = 1; $s <= (int) $sec['count']; $s++) $push('s' . $s, '', $s);
      }
    }
    return $out;
  }

  private static function key_ok($sec, $key) {
    if ($sec['layout'] === 'rows') return (bool) preg_match('/^r(\d+)c(\d+)$/', $key, $m) && $m[1] >= 1 && $m[1] <= $sec['rows'] && $m[2] >= 1 && $m[2] <= self::row_len($sec, (int) $m[1]);
    if ($sec['layout'] === 'tables') return (bool) preg_match('/^t(\d+)s(\d+)$/', $key, $m) && $m[1] >= 1 && $m[1] <= $sec['tables'] && $m[2] >= 1 && $m[2] <= $sec['perTable'];
    return (bool) preg_match('/^s(\d+)$/', $key, $m) && $m[1] >= 1 && $m[1] <= $sec['count'];
  }
  private static function int_in($v, $lo, $hi, $what) {
    $ok = (is_int($v) || (is_string($v) && preg_match('/^\d+$/', trim($v))) || (is_float($v) && floor($v) == $v));
    $n = $ok ? (int) $v : null;
    if (!$ok || $n < $lo || $n > $hi) TJ_Rest::fail(400, $what . ' must be a whole number from ' . $lo . ' to ' . $hi);
    return $n;
  }

  /**
   * Checks the chart sent by the event form. $tiers = the event's checked ticket types (same order as the form sent them);
   * a section names its ticket type by tierRef (index in that list), by tierId, or neither (= every ticket type).
   * $taken = seat ids already sold (they must stay in the chart). Returns null when seating is off.
   */
  public static function clean($raw, $tiers, $taken) {
    $on = is_array($raw) && self::g($raw, 'enabled') !== false && is_array(self::g($raw, 'sections')) && count($raw['sections']);
    if (!$on) {
      if ($taken) TJ_Rest::fail(400, 'Seats are already sold for this event, so assigned seating can\'t be turned off');
      return null;
    }
    $anySeated = false;
    foreach ($tiers as $t) if (empty($t['deleted']) && self::g($t, 'seated') !== false) $anySeated = true;
    if (!$anySeated) TJ_Rest::fail(400, 'Turn on 🪑 Assigned seat for at least one ticket, or choose General admission for the whole event');
    if (count($raw['sections']) > self::MAX_SECTIONS) TJ_Rest::fail(400, 'A seating chart can have up to ' . self::MAX_SECTIONS . ' sections');
    $ids = array(); $sections = array(); $seen = array();
    foreach (array_values($raw['sections']) as $i => $s) {
      if (!is_array($s)) $s = array();
      $name = self::clip(self::g($s, 'name'), self::MAX_NAME);
      if ($name === '') TJ_Rest::fail(400, 'Seating section #' . ($i + 1) . ' needs a name');
      $zone = self::clip(self::g($s, 'zone'), self::MAX_NAME);
      $full = $zone !== '' ? $zone . ' · ' . $name : $name;
      $lk = function_exists('mb_strtolower') ? mb_strtolower($full) : strtolower($full);
      if (isset($seen[$lk])) TJ_Rest::fail(400, 'Two seating sections are called "' . $full . '". Give each section its own name.');
      $seen[$lk] = true;
      $id = is_scalar(self::g($s, 'id')) ? (string) $s['id'] : '';
      if (!preg_match('/^sec_[a-z0-9]{4,20}$/', $id) || isset($ids[$id])) $id = 'sec_' . strtolower(substr(bin2hex(random_bytes(5)), 0, 8));
      $ids[$id] = true;
      $tierId = '';
      $ref = self::g($s, 'tierRef');
      if (is_int($ref) && $ref >= 0) {
        if (!isset($tiers[$ref])) TJ_Rest::fail(400, '"' . $name . '": choose a ticket type that is in the list');
        $tierId = $tiers[$ref]['id'];
      } elseif (is_scalar(self::g($s, 'tierId')) && (string) $s['tierId'] !== '') {
        foreach ($tiers as $t) if ($t['id'] === (string) $s['tierId']) $tierId = $t['id'];
        if ($tierId === '') TJ_Rest::fail(400, '"' . $name . '": choose a ticket type that is in the list');
      }
      if ($tierId !== '') foreach ($tiers as $t) if ($t['id'] === $tierId && self::g($t, 'seated') === false) TJ_Rest::fail(400, '"' . $name . '" is linked to "' . $t['name'] . '", which is a general admission ticket (no seat). Link the section to a ticket with 🪑 Assigned seat turned on, or turn it on for "' . $t['name'] . '".');
      $layout = in_array(self::g($s, 'layout'), self::$LAYOUTS, true) ? $s['layout'] : 'count';
      $look = in_array(self::g($s, 'look'), self::$LOOKS, true) ? $s['look'] : 'chair';
      $sec = array('id' => $id, 'name' => $name, 'tierId' => $tierId, 'layout' => $layout, 'look' => $look);
      if ($zone !== '') $sec['zone'] = $zone;
      if ($layout === 'rows') {
        $sec['rows'] = self::int_in(self::g($s, 'rows'), 1, self::MAX_ROWS, '"' . $name . '": number of rows');
        $sec['cols'] = self::int_in(self::g($s, 'cols'), 1, self::MAX_COLS, '"' . $name . '": seats per row');
        $rn = array();
        foreach (array_slice(is_array(self::g($s, 'rowNames')) ? array_values($s['rowNames']) : array(), 0, $sec['rows']) as $x) $rn[] = self::clip($x, 12);
        if (array_filter($rn, 'strlen')) $sec['rowNames'] = $rn;
        if (is_array(self::g($s, 'rowSeats'))) {
          $src = array_values($s['rowSeats']); $rs = array(); $diff = false;
          for ($k = 0; $k < $sec['rows']; $k++) { $v = isset($src[$k]) && is_numeric($src[$k]) && (int) $src[$k] == $src[$k] && $src[$k] >= 1 && $src[$k] <= $sec['cols'] ? (int) $src[$k] : $sec['cols']; $rs[] = $v; if ($v !== $sec['cols']) $diff = true; }
          if ($diff) $sec['rowSeats'] = $rs;
        }
        $form = in_array(self::g($s, 'form'), self::$FORMS, true) ? $s['form'] : 'rect';
        if ($form !== 'rect') $sec['form'] = $form;
        if ($form === 'arc') $sec['curve'] = self::num(self::g($s, 'curve'), 10, 300, 90);
        if ($form === 'poly') {
          $pts = array();
          foreach (array_slice(is_array(self::g($s, 'poly')) ? array_values($s['poly']) : array(), 0, self::MAX_POLY) as $p) if (is_array($p) && count($p) >= 2) { $p = array_values($p); $pts[] = array(self::num($p[0], 0, self::MAP_W, 0, 1), self::num($p[1], 0, self::MAP_H, 0, 1)); }
          if (count($pts) < 3) TJ_Rest::fail(400, '"' . $name . '": draw at least 3 corners for its shape');
          $sec['poly'] = $pts;
        }
      } elseif ($layout === 'tables') {
        $sec['tables'] = self::int_in(self::g($s, 'tables'), 1, self::MAX_TABLES, '"' . $name . '": number of tables');
        $sec['perTable'] = self::int_in(self::g($s, 'perTable'), 1, self::MAX_PER_TABLE, '"' . $name . '": seats per table');
        $sec['shape'] = in_array(self::g($s, 'shape'), self::$SHAPES, true) ? $s['shape'] : 'round';
        $tn = array();
        foreach (array_slice(is_array(self::g($s, 'tableNames')) ? array_values($s['tableNames']) : array(), 0, $sec['tables']) as $x) $tn[] = self::clip($x, 30);
        if (array_filter($tn, 'strlen')) $sec['tableNames'] = $tn;
      } else {
        $sec['count'] = self::int_in(self::g($s, 'count'), 1, self::MAX_COUNT, '"' . $name . '": number of seats');
      }
      // where it sits on the seat map and how it looks there
      if (self::g($s, 'x') !== null && self::g($s, 'y') !== null) { $sec['x'] = self::num($s['x'], 0, self::MAP_W, self::MAP_W / 2, 1); $sec['y'] = self::num($s['y'], 0, self::MAP_H, self::MAP_H / 2, 1); }
      $rot = self::num(self::g($s, 'rot'), -180, 180, 0); if ($rot) $sec['rot'] = $rot;
      if (self::g($s, 'gap') !== null) $sec['gap'] = self::num($s['gap'], 6, 60, 16, 1);
      if (self::hex(self::g($s, 'color')) !== '') $sec['color'] = self::hex($s['color']);
      $lks = array();
      if (is_array(self::g($s, 'seatLooks'))) foreach (array_slice($s['seatLooks'], 0, self::MAX_TOTAL, true) as $k => $v) if (in_array($v, self::$LOOKS, true) && $v !== $look && self::key_ok($sec, (string) $k)) $lks[(string) $k] = $v;
      if ($lks) $sec['seatLooks'] = $lks;
      $bl = array();
      if (is_array(self::g($s, 'blocked'))) foreach ($s['blocked'] as $k) if (is_scalar($k) && self::key_ok($sec, (string) $k) && !in_array((string) $k, $bl, true) && count($bl) < self::MAX_TOTAL) $bl[] = (string) $k;
      if ($bl) $sec['blocked'] = $bl;
      $sn = array();
      if (is_array(self::g($s, 'seatNames'))) {
        foreach (array_slice($s['seatNames'], 0, self::MAX_TOTAL, true) as $k => $v) { $nm = self::clip($v, 30); if ($nm !== '' && self::key_ok($sec, (string) $k)) $sn[(string) $k] = $nm; }
      }
      if ($sn) $sec['seatNames'] = $sn;
      $sections[] = $sec;
    }
    $seating = array('sections' => $sections);
    $map = self::clean_map(self::g($raw, 'map'));
    if ($map) $seating['map'] = $map;
    $seats = self::expand($seating);
    if (!$seats) TJ_Rest::fail(400, 'The seating chart needs at least one seat for sale');
    if (count($seats) > self::MAX_TOTAL) TJ_Rest::fail(400, 'A seating chart can have up to ' . number_format(self::MAX_TOTAL) . ' seats (this one has ' . number_format(count($seats)) . ')');
    $have = array();
    foreach ($seats as $x) $have[$x['id']] = true;
    foreach (array_keys($taken) as $id) if (!isset($have[$id])) { $p = explode('.', $id); TJ_Rest::fail(400, 'A seat that is already sold (' . (isset($p[1]) ? $p[1] : $id) . ') would be removed from the chart or marked not for sale. Sold seats must stay.'); }
    return $seating;
  }

  /** The seat map board: the venue picture behind it and the things drawn on it (stage, bar, doors, labels …). */
  private static function clean_map($raw) {
    if (!is_array($raw)) return null;
    $out = array();
    $bg = trim(substr(is_scalar(self::g($raw, 'bg')) ? (string) $raw['bg'] : '', 0, 500));
    if ($bg !== '') {
      if (!preg_match('~^(/uploads/[\w.-]+|https?://[^\s"\'()\\\\<>]+)$~', $bg)) TJ_Rest::fail(400, 'The venue map picture link is not valid');
      $out['bg'] = $bg; $out['bgOpacity'] = self::num(self::g($raw, 'bgOpacity'), 0.1, 1, 0.6, 2);
    }
    $ids = array(); $objs = array();
    foreach (array_slice(is_array(self::g($raw, 'objects')) ? array_values($raw['objects']) : array(), 0, self::MAX_OBJECTS) as $o) {
      if (!is_array($o) || !in_array(self::g($o, 'type'), self::$OBJECTS, true)) continue;
      $id = is_scalar(self::g($o, 'id')) ? (string) $o['id'] : '';
      if (!preg_match('/^ob_[a-z0-9]{4,20}$/', $id) || isset($ids[$id])) $id = 'ob_' . strtolower(substr(bin2hex(random_bytes(5)), 0, 8));
      $ids[$id] = true;
      $x = array('id' => $id, 'type' => $o['type'], 'label' => self::clip(self::g($o, 'label'), 30), 'x' => self::num(self::g($o, 'x'), 0, self::MAP_W, self::MAP_W / 2, 1), 'y' => self::num(self::g($o, 'y'), 0, self::MAP_H, self::MAP_H / 2, 1),
        'w' => self::num(self::g($o, 'w'), 10, self::MAP_W, 120, 1), 'h' => self::num(self::g($o, 'h'), 10, self::MAP_H, 50, 1), 'rot' => self::num(self::g($o, 'rot'), -180, 180, 0), 'shape' => in_array(self::g($o, 'shape'), self::$OBJ_SHAPES, true) ? $o['shape'] : 'rect');
      if (self::hex(self::g($o, 'color')) !== '') $x['color'] = self::hex($o['color']);
      $objs[] = $x;
    }
    if ($objs) $out['objects'] = $objs;
    return $out ? $out : null;
  }

  /** Seat ids already sold for an event, as a set (refunded orders free their seats again). */
  public static function taken($event_id) {
    $s = array();
    foreach (TJ_Store::orders() as $o) {
      if ($o['eventId'] !== $event_id || $o['status'] === 'refunded') continue;
      foreach ((array) self::g($o, 'tickets', array()) as $t) if (!empty($t['seatId']) && empty($t['refunded']) && empty($t['void'])) $s[$t['seatId']] = true;
    }
    return $s;
  }

  /**
   * Seats for new tickets. $tierIds = ticket type of each new ticket (in order); $wanted = seat id the buyer picked for each (or '').
   * $strict: a picked seat that is gone fails (the buyer chooses again); otherwise the best free seat is given instead.
   * Returns one array('seatId', 'seat') per ticket, or nulls when the event has no seating chart.
   */
  public static function assign($ev, $tierIds, $wanted, $strict = true) {
    $seating = self::g($ev, 'seating');
    if (!is_array($seating) || empty($seating['sections'])) return array_fill(0, count($tierIds), null);
    $seats = self::expand($seating);
    $by = array();
    foreach ($seats as $x) $by[$x['id']] = $x;
    $taken = self::taken($ev['id']);
    $out = array_fill(0, count($tierIds), null);
    $tierName = function ($id) use ($ev) { foreach ($ev['tiers'] as $t) if ($t['id'] === $id) return $t['name']; return 'this ticket'; };
    $ga = array(); // general admission tickets never get a seat
    foreach ($tierIds as $i => $tid) $ga[$i] = !self::tier_seated($ev, $tid);
    foreach ($tierIds as $i => $tid) {
      $want = isset($wanted[$i]) && is_scalar($wanted[$i]) ? (string) $wanted[$i] : '';
      if ($want === '' || $ga[$i]) continue;
      $s = isset($by[$want]) ? $by[$want] : null;
      $ok = $s && ($s['tierId'] === '' || $s['tierId'] === $tid) && !isset($taken[$want]);
      if (!$ok) {
        if (!$strict) continue;
        if (!$s) TJ_Rest::fail(400, 'One of the seats you picked is not in this event\'s seating chart. Please pick your seats again.');
        if ($s['tierId'] !== '' && $s['tierId'] !== $tid) TJ_Rest::fail(400, $s['label'] . ' is not a "' . $tierName($tid) . '" seat. Please pick a seat in the right section.');
        TJ_Rest::fail(409, 'Sorry, ' . $s['label'] . ' was just taken. Please pick another seat.');
      }
      $taken[$want] = true; $out[$i] = $s;
    }
    foreach ($tierIds as $i => $tid) {
      if ($out[$i] || $ga[$i]) continue;
      $pick = null;
      foreach ($seats as $x) if (($x['tierId'] === '' || $x['tierId'] === $tid) && !isset($taken[$x['id']])) { $pick = $x; break; }
      if (!$pick) TJ_Rest::fail(409, 'No seats are left for "' . $tierName($tid) . '"');
      $taken[$pick['id']] = true; $out[$i] = $pick;
    }
    return array_map(function ($s) { return $s ? array('seatId' => $s['id'], 'seat' => $s['label']) : null; }, $out);
  }

  /** What the event page needs: the chart and the seats already sold. */
  public static function public_seating($ev) {
    $seating = self::g($ev, 'seating');
    if (!is_array($seating) || empty($seating['sections'])) return null;
    $out = array('sections' => $seating['sections'], 'taken' => array_keys(self::taken($ev['id'])), 'total' => count(self::expand($seating)));
    if (!empty($seating['map'])) $out['map'] = $seating['map'];
    return $out;
  }
  /** Free seats per ticket type id ('' = seats every ticket type can use are counted for each). */
  public static function caps($ev) {
    $seating = self::g($ev, 'seating');
    if (!is_array($seating) || empty($seating['sections'])) return null;
    $seats = self::expand($seating);
    $taken = self::taken($ev['id']);
    $caps = array();
    foreach ($ev['tiers'] as $t) {
      if (self::g($t, 'seated') === false) { $caps[$t['id']] = PHP_INT_MAX; continue; } // general admission: only its own quantity counts
      $n = 0;
      foreach ($seats as $x) if (($x['tierId'] === '' || $x['tierId'] === $t['id']) && !isset($taken[$x['id']])) $n++;
      $caps[$t['id']] = $n;
    }
    return $caps;
  }
}
