# מפת ההודעות — כל מקום שהאתר שולח ממנו הודעה

כל שורה היא פונקציה בשרת ששולחת הודעה: באילו ערוצים (מייל, וואטסאפ, push) ועל מי. הטבלה **נוצרת מהקוד** (MEH-3594) ולא נכתבת ביד: `tests/test_meh3594_notifications_map.py` קורא את האינוונטר של MEH-2952 ואת קריאות ה-push, ונכשל כשהקוד והטבלה לא תואמים.

**כשמוסיפים הודעה חדשה:** שני טסטים יאדימו (האינוונטר של MEH-2952 והמפה). מוסיפים pin, מחדשים את המפה בפקודה שבראש הטסט, ו**קוראים את השורה החדשה**: האם היא מגיעה לקוראת בכל ערוץ שהיא צריכה? הודעה למנהלת בוואטסאפ = תבנית Meta דרך `ping_admin` בלבד (MEH-3589). הודעה ללקוחה בוואטסאפ מחוץ לחלון 24 השעות = תבנית בלבד, לעולם לא `send_text`.

ערוץ אחד הוא לא בהכרח באג: איפוס סיסמה הוא מייל בלבד בכוונה. הטבלה נועדה לכך שההחלטה תהיה גלויה.

**מתכונים וחוויות (MEH-4150):** מה שה-AI אישר באמת מתפרסם מיד, ואז לא נשלחים `notify_admin_new_recipe` / `notify_admin_new_submission` למנהלת, ולא `notify_recipe_approved` / `notify_host_approved` לבעלת העסק (היא רואה את התוצאה על המסך). המיילים האלה נשלחים רק כשהפריט מחכה לאדמין (FLAGGED או fail-open) וכשהאדמין מאשרת ביד. **MEH-4188:** במקום מייל, כל פרסום אוטומטי (יצירה ועריכה) מוסיף שורה אחת לסיכום הבוקר של 08:00, תחת "פורסמו אוטומטית (אושרו ב-AI)", עם קישור ל-`/admin/recipes` או `/admin/experiences`.

**מה בית עסק יכול להפסיק (בדיקת ההתראות, 10/12/2026):** כל מייל לא-תפעולי לבית עסק עובר דרך `backend/app/services/owner_email_prefs.py`, ושם הטבלה `CATALOG` אומרת לאיזו קטגוריה הוא שייך. ארבע קטגוריות, כמו ב-Google Business Profile: `tips` (סדרת הקליטה, תזכורות להשלמת ההרשמה), `info_reminders` (העדכון החודשי, והשאלה על שעות הפעילות לפני חג), `customer_activity` (ביקורת חדשה), `order_reminders` (תזכורת לסמן הזמנה שהמועד שלה עבר; פועלת, `OPEN` ב-`order_mark_reminder.py`). הסיכום השבועי נשאר עם עמודה, קישור ומתג משלו (`weekly_summary_opt_out`). כולן פועלות כברירת מחדל, ובסוף כל מייל קישור "להפסקת…" לקטגוריה שלו. מה שלא בטבלה הוא תפעולי ואין לו כיבוי (הזמנה, הרשמה, אישור או דחייה, חשבון), כמו ב-Airbnb. **מייל לא-תפעולי חדש לבית עסק:** מוסיפים אותו ל-`CATALOG`, קוראים ל-`send_block_reason` לפני השליחה ומוסיפים את `stop_footer` לגוף ולכותרות. תזכורת שעוברת בשבת או בחג מחכה ליום החול הבא; טיפים ועדכון חודשי גם לא יוצאים כשבית העסק כבר קיבל מייל לא-תפעולי ב-20 השעות האחרונות.

**בקשת גישה (MEH-4590):** `request_access` כותבת לבעלת העסק. כשלעמוד אין חשבון, המייל הולך למנהלת, אף שבטבלה כתוב "בעלת העסק".

<!-- BEGIN GENERATED: tests/test_meh3594_notifications_map.py -->

| קובץ (`backend/app/`) | פונקציה | ערוצים | על מי |
|---|---|---|---|
| `routers/admin_decisions.py` | `_queue_approved_email` | מייל | בעלת העסק |
| `routers/admin_decisions.py` | `reject_producer` | מייל | בעלת העסק |
| `routers/admin_decisions.py` | `request_producer_changes` | מייל | בעלת העסק |
| `routers/admin_kashrut.py` | `kashrut_expiry_reminders` | וואטסאפ | בעלת העסק |
| `routers/admin_outreach.py` | `thank_suggester` | מייל | בלי שורת עסק |
| `routers/marketing.py` | `_send_contact_email` | מייל | בלי שורת עסק |
| `routers/marketing.py` | `_send_newsletter_confirm` | מייל | בלי שורת עסק |
| `routers/marketing.py` | `_send_newsletter_welcome` | מייל | בלי שורת עסק |
| `routers/producer_claim.py` | `claim_producer` | מייל | בעלת העסק |
| `routers/producer_owner_invite.py` | `_claim_and_create` | מייל | בעלת העסק |
| `routers/producer_owner_invite_existing.py` | `accept_owner_invite_existing` | מייל | בעלת העסק |
| `routers/report_info.py` | `report_producer_info` | מייל | בית עסק / מנהלת |
| `routers/report_info.py` | `report_review` | מייל | בית עסק / מנהלת |
| `routers/whatsapp_webhook.py` | `_maybe_process_optout` | וואטסאפ | בלי שורת עסק |
| `services/access_request.py` | `request_access` | מייל | בעלת העסק |
| `services/admin_digest.py` | `send_morning_digest` | מייל | בלי שורת עסק |
| `services/alert_reply.py` | `point_to_business` | וואטסאפ | לקוחה |
| `services/alert_sends.py` | `push_alert` | push | לקוחה |
| `services/alert_sends.py` | `resume_from_tap` | וואטסאפ | לקוחה |
| `services/alert_sends.py` | `stop_from_tap` | וואטסאפ | לקוחה |
| `services/auth_emails.py` | `send_admin_access_notice` | מייל | משתמשת (חשבון) |
| `services/auth_emails.py` | `send_admin_connection_notice` | מייל | משתמשת (חשבון) |
| `services/auth_emails.py` | `send_deletion_email` | מייל | משתמשת (חשבון) |
| `services/auth_emails.py` | `send_duplicate_attempt_email` | מייל | משתמשת (חשבון) |
| `services/auth_emails.py` | `send_email_changed_notice` | מייל | משתמשת (חשבון) |
| `services/auth_emails.py` | `send_owner_invite_code_email` | מייל | בית עסק / מנהלת |
| `services/auth_emails.py` | `send_owner_invite_email` | מייל | בית עסק / מנהלת |
| `services/auth_emails.py` | `send_ownership_link_email` | מייל | בית עסק / מנהלת |
| `services/auth_emails.py` | `send_passkey_notice` | מייל | משתמשת (חשבון) |
| `services/auth_emails.py` | `send_password_changed_notice` | מייל | משתמשת (חשבון) |
| `services/auth_emails.py` | `send_reset_email` | מייל | משתמשת (חשבון) |
| `services/auth_emails.py` | `send_verify_email` | מייל | משתמשת (חשבון) |
| `services/auth_emails.py` | `send_welcome_email` | מייל | משתמשת (חשבון) |
| `services/auth_notifications.py` | `notify_admin_claim_link_requested` | מייל | בית עסק / מנהלת |
| `services/auth_notifications.py` | `notify_admin_new_producer` | מייל + וואטסאפ | בית עסק / מנהלת |
| `services/auth_notifications.py` | `notify_admin_producer_resubmit` | מייל + וואטסאפ | בית עסק / מנהלת |
| `services/auth_notifications.py` | `notify_admin_producer_review_ready` | מייל + וואטסאפ | בית עסק / מנהלת |
| `services/auth_notifications.py` | `notify_admin_producer_sensitive_edit` | מייל | בית עסק / מנהלת |
| `services/auth_notifications.py` | `notify_admin_shop_connected` | מייל | בעלת העסק |
| `services/auth_notifications.py` | `notify_producer_approved` | וואטסאפ | בעלת העסק |
| `services/auth_notifications.py` | `notify_producer_changes_requested` | וואטסאפ | בעלת העסק |
| `services/auth_notifications.py` | `notify_producer_registered` | וואטסאפ | בעלת העסק |
| `services/auto_reply_watchdog.py` | `run_watchdog` | וואטסאפ | בלי שורת עסק |
| `services/billing_bills.py` | `_email_bill` | מייל | בעלת העסק |
| `services/billing_closing.py` | `_send_last` | מייל | בעלת העסק |
| `services/billing_month.py` | `send_statement` | מייל | בעלת העסק |
| `services/billing_notice.py` | `_send_letter` | מייל | בעלת העסק |
| `services/billing_start_signal.py` | `send_billing_start_signal` | מייל | בלי שורת עסק |
| `services/booking_cancellations.py` | `send_owner_delisted` | מייל | בעלת העסק |
| `services/business_push.py` | `push_new_order` | push | בית עסק / מנהלת |
| `services/business_push.py` | `push_test` | push | בית עסק / מנהלת |
| `services/cart_reminder.py` | `_send` | מייל | לקוחה |
| `services/changes_reminder.py` | `send_changes_reminders` | מייל | בעלת העסק |
| `services/cloudinary_usage_alert.py` | `_send_alert` | מייל | בלי שורת עסק |
| `services/cloudinary_usage_alert.py` | `_send_jump_alert` | מייל | בלי שורת עסק |
| `services/content_notifications.py` | `notify_admin_brand_post_failed` | מייל | בלי שורת עסק |
| `services/content_notifications.py` | `notify_kashrut_approved` | מייל | בעלת העסק |
| `services/content_notifications.py` | `notify_kashrut_rejected` | מייל | בעלת העסק |
| `services/content_notifications.py` | `notify_name_approved` | מייל | בעלת העסק |
| `services/content_notifications.py` | `notify_name_rejected` | מייל | בעלת העסק |
| `services/content_notifications.py` | `notify_owner_brand_post` | מייל | בעלת העסק |
| `services/content_notifications.py` | `notify_owner_new_review` | מייל | בעלת העסק |
| `services/content_notifications.py` | `notify_recipe_approved` | מייל | בעלת העסק |
| `services/content_notifications.py` | `notify_recipe_changes_requested` | מייל | בעלת העסק |
| `services/content_notifications.py` | `notify_recipe_rejected` | מייל | בעלת העסק |
| `services/content_notifications.py` | `notify_reviewer_reply` | מייל | לקוחה |
| `services/content_notifications.py` | `notify_video_approved` | מייל | בעלת העסק |
| `services/content_notifications.py` | `notify_video_rejected` | מייל | בעלת העסק |
| `services/delivery_waitlist.py` | `_notify_cities` | מייל | לקוחה |
| `services/delivery_waitlist.py` | `send_host_confirmation` | מייל | לקוחה |
| `services/draft_merge_emails.py` | `send_keep_owner_merged` | מייל | בית עסק / מנהלת |
| `services/draft_merge_emails.py` | `send_other_owner_merged` | מייל | בית עסק / מנהלת |
| `services/draft_merge_emails.py` | `send_owner_draft_merged` | מייל | בית עסק / מנהלת |
| `services/email_failure_digest.py` | `tell_owner` | וואטסאפ | בעלת העסק |
| `services/email_log.py` | `resend` | מייל | בלי שורת עסק |
| `services/email_outbox.py` | `_handle` | מייל | בלי שורת עסק |
| `services/experience_notifications.py` | `notify_host_approved` | מייל | בעלת העסק |
| `services/experience_notifications.py` | `notify_host_changes_requested` | מייל | בעלת העסק |
| `services/experience_notifications.py` | `notify_host_rejected` | מייל | בעלת העסק |
| `services/experience_notifications.py` | `notify_host_taken_down` | מייל | בעלת העסק |
| `services/group_buy_goal_flap.py` | `send_below_goal_emails` | מייל | לקוחה |
| `services/group_buy_no_show.py` | `send_group_buy_no_show_email` | מייל | לקוחה |
| `services/group_buy_notifications.py` | `_tell_participant` | מייל | לקוחה |
| `services/group_buy_notifications.py` | `notify_producer_funded` | מייל | בעלת העסק |
| `services/group_buy_notifications.py` | `notify_producer_late_joiner` | מייל | בעלת העסק |
| `services/group_buy_notifications.py` | `send_business_news` | מייל | בעלת העסק |
| `services/holiday_campaigns.py` | `_send_one` | מייל | בלי שורת עסק |
| `services/holiday_hours.py` | `send_holiday_hours_emails` | מייל | בעלת העסק |
| `services/image_mirror.py` | `check_bucket_size` | מייל | בלי שורת עסק |
| `services/job_staleness.py` | `_alert` | מייל | בלי שורת עסק |
| `services/onboarding_followup.py` | `send_due_followups` | מייל | בעלת העסק |
| `services/order_destination_verify.py` | `match_inbound` | וואטסאפ | בית עסק / מנהלת |
| `services/order_destination_verify.py` | `start` | מייל | בית עסק / מנהלת |
| `services/owner_detach.py` | `send_owner_detached_email` | מייל | בעלת העסק |
| `services/owner_notices.py` | `mail_owner_after` | מייל | בעלת העסק |
| `services/page_freshness.py` | `send_freshness_emails` | מייל | בעלת העסק |
| `services/page_freshness_digest.py` | `send_stale_digest` | מייל | בלי שורת עסק |
| `services/pending_nudge.py` | `send_pending_nudges` | מייל | בעלת העסק |
| `services/people_count_alert.py` | `_email_admin` | מייל | בלי שורת עסק |
| `services/prepay_refunds.py` | `send_mails` | מייל | בעלת העסק |
| `services/product_order_arrival.py` | `_reply` | וואטסאפ | לקוחה |
| `services/product_order_auto_answer.py` | `answer` | וואטסאפ | לקוחה |
| `services/product_order_outbox.py` | `_mail.send` | מייל | בעלת העסק |
| `services/product_order_outbox.py` | `_wa.send` | וואטסאפ | בית עסק / מנהלת |
| `services/registration_emails.py` | `_send_lines` | מייל | לקוחה |
| `services/registration_emails.py` | `_send_rows` | מייל | לקוחה |
| `services/registration_emails.py` | `send_owner_below_minimum` | מייל | בעלת העסק |
| `services/registration_emails.py` | `send_owner_cancellation` | מייל | בעלת העסק |
| `services/registration_emails.py` | `send_owner_new_registration` | מייל | בעלת העסק |
| `services/registration_emails.py` | `send_registrant_course_changed` | מייל | לקוחה |
| `services/registration_emails.py` | `send_visitor_confirmation` | מייל | לקוחה |
| `services/registration_emails.py` | `send_waitlist_confirmation` | מייל | לקוחה |
| `services/registration_emails.py` | `send_waitlist_offer` | מייל | לקוחה |
| `services/report_notifications.py` | `notify_admin_new_report` | מייל | בית עסק / מנהלת |
| `services/rescue_business_emails.py` | `send_business_refund_email` | מייל | בעלת העסק |
| `services/rescue_business_emails.py` | `send_business_release_email` | מייל | בעלת העסק |
| `services/rescue_business_emails.py` | `send_business_reservation_email` | מייל | בעלת העסק |
| `services/rescue_digest.py` | `_digest_one` | וואטסאפ | בעלת העסק |
| `services/rescue_emails.py` | `_send_bag_cancelled` | מייל | לקוחה |
| `services/rescue_emails.py` | `send_cancel_email` | מייל | לקוחה |
| `services/rescue_emails.py` | `send_reservation_email` | מייל | לקוחה |
| `services/rescue_no_show.py` | `send_no_show_email` | מייל | לקוחה |
| `services/staff_emails.py` | `send_staff_invite_email` | מייל | בית עסק / מנהלת |
| `services/submission_confirmation.py` | `send_submission_confirmation` | מייל | בעלת העסק |
| `services/weekly_owner_summary.py` | `send_weekly_summaries` | מייל | בעלת העסק |
| `services/whatsapp_template_alerts.py` | `on_change` | מייל | בלי שורת עסק |

<!-- END GENERATED -->
