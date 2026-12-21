<?php
/**
 * Keeps the theme connected to GitHub (github.com/djpayne242/ticket-junkies-2.0).
 * Every TicketJunkies release includes the theme zip; when a newer one is published,
 * WordPress shows "Update available" under Appearance → Themes and Dashboard → Updates.
 * Your own changes live in the TicketJunkies Child theme, which updates never touch.
 */
if (!defined('ABSPATH')) exit;

final class TJT_Updater {
  const REPO = 'djpayne242/ticket-junkies-2.0';
  const ASSET = 'ticketjunkies-theme.zip';
  const CACHE = 'tjt_github_release';

  /** Folder name of this theme (normally "ticketjunkies-theme"). */
  public static function slug() { return basename(get_template_directory()); }

  public static function init() {
    add_filter('pre_set_site_transient_update_themes', [__CLASS__, 'inject']);
    add_filter('upgrader_source_selection', [__CLASS__, 'fix_folder'], 10, 4);
    add_action('upgrader_process_complete', function () { delete_site_transient(self::CACHE); }, 10, 0);
    // Appearance → Themes: "Check GitHub for theme updates now"
    add_action('admin_init', function () {
      if (!isset($_GET['tjt_check_updates']) || !current_user_can('update_themes')) return;
      check_admin_referer('tjt_check_updates');
      delete_site_transient(self::CACHE);
      delete_site_transient('update_themes');
      wp_update_themes();
      wp_safe_redirect(admin_url('themes.php?tjt_checked=1'));
      exit;
    });
    add_action('admin_notices', function () {
      $screen = function_exists('get_current_screen') ? get_current_screen() : null;
      if (!$screen || $screen->id !== 'themes' || !current_user_can('update_themes')) return;
      $cur = wp_get_theme(self::slug())->get('Version');
      if (!empty($_GET['tjt_checked'])) {
        $r = self::release();
        $msg = $r && version_compare($r['version'], $cur, '>')
          ? sprintf(__('TicketJunkies theme %s is available. Click "Update now" on the theme.', 'ticketjunkies-theme'), esc_html($r['version']))
          : sprintf(__('The TicketJunkies theme is up to date (version %s).', 'ticketjunkies-theme'), esc_html($cur));
        echo '<div class="notice notice-info is-dismissible"><p>' . $msg . '</p></div>';
        return;
      }
      $child = get_stylesheet() !== get_template();
      echo '<div class="notice notice-info"><p><strong>TicketJunkies theme ' . esc_html($cur) . '</strong> · '
        . '<a href="' . esc_url(wp_nonce_url(admin_url('themes.php?tjt_check_updates=1'), 'tjt_check_updates')) . '">' . esc_html__('Check GitHub for theme updates', 'ticketjunkies-theme') . '</a>'
        . ($child ? '' : ' · ' . esc_html__('Tip: install and activate "TicketJunkies Child" for your own code changes, so updates never overwrite them.', 'ticketjunkies-theme'))
        . '</p></div>';
    });
  }

  /** Latest GitHub release with the theme zip: ['version','zip','url'] or null. Cached for 6 hours. */
  public static function release() {
    $c = get_site_transient(self::CACHE);
    if (is_array($c)) return $c ? $c : null;
    $res = wp_remote_get('https://api.github.com/repos/' . self::REPO . '/releases/latest', [
      'timeout' => 10, 'headers' => ['Accept' => 'application/vnd.github+json', 'User-Agent' => 'TicketJunkies-Theme/' . TJT_VERSION],
    ]);
    $out = [];
    if (!is_wp_error($res) && wp_remote_retrieve_response_code($res) === 200) {
      $j = json_decode(wp_remote_retrieve_body($res), true);
      if (is_array($j) && !empty($j['tag_name'])) {
        foreach ((array) ($j['assets'] ?? []) as $a) {
          if (($a['name'] ?? '') === self::ASSET || preg_match('/^TicketJunkies-Theme-v?[0-9][0-9.]*\.zip$/i', (string) ($a['name'] ?? ''))) { // v3.0.49: versioned zip name, old name still accepted
            $out = ['version' => ltrim((string) $j['tag_name'], 'vV'), 'zip' => (string) $a['browser_download_url'], 'url' => (string) ($j['html_url'] ?? 'https://github.com/' . self::REPO)];
          }
        }
      }
    }
    set_site_transient(self::CACHE, $out, $out ? 6 * HOUR_IN_SECONDS : HOUR_IN_SECONDS);
    return $out ? $out : null;
  }

  public static function inject($transient) {
    if (!is_object($transient) || empty($transient->checked)) return $transient;
    $slug = self::slug();
    $cur = wp_get_theme($slug)->get('Version');
    $r = self::release();
    $item = ['theme' => $slug, 'new_version' => $r ? $r['version'] : $cur, 'url' => $r ? $r['url'] : 'https://github.com/' . self::REPO,
      'package' => $r ? $r['zip'] : '', 'requires' => '6.0', 'requires_php' => '7.4'];
    if (!isset($transient->response) || !is_array($transient->response)) $transient->response = [];
    if ($r && version_compare($r['version'], $cur, '>')) { $transient->response[$slug] = $item; }
    else { unset($transient->response[$slug]); if (!isset($transient->no_update) || !is_array($transient->no_update)) $transient->no_update = []; $transient->no_update[$slug] = $item; }
    return $transient;
  }

  /** The update zip must unpack into the same theme folder, so WordPress keeps it active. */
  public static function fix_folder($source, $remote_source, $upgrader, $extra = []) {
    if (empty($extra['theme']) || $extra['theme'] !== self::slug()) return $source;
    global $wp_filesystem;
    $want = trailingslashit($remote_source) . self::slug() . '/';
    if (untrailingslashit($source) === untrailingslashit($want)) return $source;
    if ($wp_filesystem && $wp_filesystem->move($source, $want, true)) return $want;
    return $source;
  }
}
TJT_Updater::init();
