<?php
/**
 * Assigned seating for events: the organizer's seating chart (sections of seats) and which seats are taken.
 * A chart is a list of sections. Each section is linked to one ticket type (or to all of them) and is laid out as
 *   count:  just a number of seats (Seat 1, Seat 2 …)
 *   rows:   rows × seats per row (Row A Seat 1 …)
 *   tables: tables × seats per table (Table 1 Seat 1 …)
 * Every seat has a fixed id "<sectionId>.<key>" (key s3, r2c5 or t4s2) and a printed label such as
 * "VIP Lounge · Table 4 · Seat 2". Organizers can rename rows, tables and single seats.
 * Same rules as seating.mjs in the stand-alone site, and the seat map in assets/tj-app.js.
 */
if (!defined('ABSPATH')) exit;

class TJ_Seating {
  const MAX_SECTIONS = 20, MAX_COUNT = 2000, MAX_ROWS = 60, MAX_COLS = 60, MAX_TABLES = 150, MAX_PER_TABLE = 20, MAX_TOTAL = 5000, MAX_NAME = 40;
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

  /** Every seat of a chart, in "best seat first" order (section order, then row/table order). */
  public static function expand($seating) {
    $out = array();
    if (!is_array($seating) || !isset($seating['sections']) || !is_array($seating['sections'])) return $out;
    foreach ($seating['sections'] as $sec) {
      $names = is_array(self::g($sec, 'seatNames')) ? $sec['seatNames'] : array();
      $tier = (string) self::g($sec, 'tierId', '');
      $push = function ($key, $group, $n) use (&$out, $sec, $names, $tier) {
        $seatName = isset($names[$key]) && $names[$key] !== '' ? $names[$key] : 'Seat ' . $n;
        $out[] = array('id' => $sec['id'] . '.' . $key, 'sectionId' => $sec['id'], 'tierId' => $tier, 'label' => implode(' · ', array_filter(array($sec['name'], $group, $seatName), 'strlen')));
      };
      $layout = self::g($sec, 'layout', 'count');
      if ($layout === 'rows') {
        $rn = is_array(self::g($sec, 'rowNames')) ? $sec['rowNames'] : array();
        for ($r = 1; $r <= (int) $sec['rows']; $r++) {
          $row = isset($rn[$r - 1]) && $rn[$r - 1] !== '' ? $rn[$r - 1] : self::row_letter($r);
          for ($c = 1; $c <= (int) $sec['cols']; $c++) $push('r' . $r . 'c' . $c, 'Row ' . $row, $c);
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
    if ($sec['layout'] === 'rows') return (bool) preg_match('/^r(\d+)c(\d+)$/', $key, $m) && $m[1] >= 1 && $m[1] <= $sec['rows'] && $m[2] >= 1 && $m[2] <= $sec['cols'];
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
    if (count($raw['sections']) > self::MAX_SECTIONS) TJ_Rest::fail(400, 'A seating chart can have up to ' . self::MAX_SECTIONS . ' sections');
    $ids = array(); $sections = array(); $seen = array();
    foreach (array_values($raw['sections']) as $i => $s) {
      if (!is_array($s)) $s = array();
      $name = self::clip(self::g($s, 'name'), self::MAX_NAME);
      if ($name === '') TJ_Rest::fail(400, 'Seating section #' . ($i + 1) . ' needs a name');
      $lk = function_exists('mb_strtolower') ? mb_strtolower($name) : strtolower($name);
      if (isset($seen[$lk])) TJ_Rest::fail(400, 'Two seating sections are called "' . $name . '". Give each section its own name.');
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
      $layout = in_array(self::g($s, 'layout'), self::$LAYOUTS, true) ? $s['layout'] : 'count';
      $look = in_array(self::g($s, 'look'), self::$LOOKS, true) ? $s['look'] : 'chair';
      $sec = array('id' => $id, 'name' => $name, 'tierId' => $tierId, 'layout' => $layout, 'look' => $look);
      if ($layout === 'rows') {
        $sec['rows'] = self::int_in(self::g($s, 'rows'), 1, self::MAX_ROWS, '"' . $name . '": number of rows');
        $sec['cols'] = self::int_in(self::g($s, 'cols'), 1, self::MAX_COLS, '"' . $name . '": seats per row');
        $rn = array();
        foreach (array_slice(is_array(self::g($s, 'rowNames')) ? array_values($s['rowNames']) : array(), 0, $sec['rows']) as $x) $rn[] = self::clip($x, 12);
        if (array_filter($rn, 'strlen')) $sec['rowNames'] = $rn;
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
      $sn = array();
      if (is_array(self::g($s, 'seatNames'))) {
        foreach (array_slice($s['seatNames'], 0, self::MAX_TOTAL, true) as $k => $v) { $nm = self::clip($v, 30); if ($nm !== '' && self::key_ok($sec, (string) $k)) $sn[(string) $k] = $nm; }
      }
      if ($sn) $sec['seatNames'] = $sn;
      $sections[] = $sec;
    }
    $seating = array('sections' => $sections);
    $seats = self::expand($seating);
    if (count($seats) > self::MAX_TOTAL) TJ_Rest::fail(400, 'A seating chart can have up to ' . number_format(self::MAX_TOTAL) . ' seats (this one has ' . number_format(count($seats)) . ')');
    $have = array();
    foreach ($seats as $x) $have[$x['id']] = true;
    foreach (array_keys($taken) as $id) if (!isset($have[$id])) { $p = explode('.', $id); TJ_Rest::fail(400, 'A seat that is already sold (' . (isset($p[1]) ? $p[1] : $id) . ') would be removed from the chart. Sold seats must stay.'); }
    return $seating;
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
    foreach ($tierIds as $i => $tid) {
      $want = isset($wanted[$i]) && is_scalar($wanted[$i]) ? (string) $wanted[$i] : '';
      if ($want === '') continue;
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
      if ($out[$i]) continue;
      $pick = null;
      foreach ($seats as $x) if (($x['tierId'] === '' || $x['tierId'] === $tid) && !isset($taken[$x['id']])) { $pick = $x; break; }
      if (!$pick) TJ_Rest::fail(409, 'No seats are left for "' . $tierName($tid) . '"');
      $taken[$pick['id']] = true; $out[$i] = $pick;
    }
    return array_map(function ($s) { return array('seatId' => $s['id'], 'seat' => $s['label']); }, $out);
  }

  /** What the event page needs: the chart and the seats already sold. */
  public static function public_seating($ev) {
    $seating = self::g($ev, 'seating');
    if (!is_array($seating) || empty($seating['sections'])) return null;
    return array('sections' => $seating['sections'], 'taken' => array_keys(self::taken($ev['id'])), 'total' => count(self::expand($seating)));
  }
  /** Free seats per ticket type id ('' = seats every ticket type can use are counted for each). */
  public static function caps($ev) {
    $seating = self::g($ev, 'seating');
    if (!is_array($seating) || empty($seating['sections'])) return null;
    $seats = self::expand($seating);
    $taken = self::taken($ev['id']);
    $caps = array();
    foreach ($ev['tiers'] as $t) {
      $n = 0;
      foreach ($seats as $x) if (($x['tierId'] === '' || $x['tierId'] === $t['id']) && !isset($taken[$x['id']])) $n++;
      $caps[$t['id']] = $n;
    }
    return $caps;
  }
}
