<?php
if (!defined('ABSPATH')) exit;
if (post_password_required()) return; ?>
<section id="comments" class="tjt-entry" style="margin-top:24px">
  <?php if (have_comments()) : ?>
    <h2><?php printf(esc_html(_n('%s comment', '%s comments', get_comments_number(), 'ticketjunkies-theme')), esc_html(number_format_i18n(get_comments_number()))); ?></h2>
    <ol class="comment-list"><?php wp_list_comments(['style' => 'ol', 'short_ping' => true, 'avatar_size' => 40]); ?></ol>
    <?php the_comments_pagination(); ?>
  <?php endif; ?>
  <?php comment_form(); ?>
</section>
