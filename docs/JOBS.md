# מפת המשימות המתוזמנות

כל מה שרץ לבד, בלי שמישהי לחצה על משהו: המשימות שהשרת מריץ (APScheduler,
בתוך תהליך ה-backend) והתזמונים של GitHub Actions.

**הטבלאות למטה נוצרות מהקוד ולא נכתבות ביד.** ‏`tests/test_meh3599_jobs_map.py`
קורא את כל קריאות `add_job` ב-`backend/app` ואת כל שורות ה-`cron:`
ב-`.github/workflows/`, ונכשל כשהמפה והקוד נפרדים. לחידוש:

```
UPDATE_JOBS_MAP=1 pytest tests/test_meh3599_jobs_map.py
```

איך לקרוא את הטבלה:

* **תזמון** — ביטוי cron עם אזור הזמן שלו, או מרווח קבוע. שעה ב-UTC זזה
  מול שעון ישראל פעמיים בשנה; שעה ב-`Asia/Jerusalem` לא.
* **נרשמת רק אם** — התנאי בקוד שבלעדיו המשימה לא נרשמת בכלל (דגל של
  פיצ'ר, בדרך כלל). «תמיד» = אין תנאי במקום הרישום. תנאי שנבדק בתוך
  המשימה עצמה, בזמן הריצה, לא מופיע כאן. שם שיובא ממודול אחר מופיע עם
  המקום שבו הוא מוגדר, כי השם לבדו לא תמיד אומר מה נבדק (למשל `_enabled`
  של `job_heartbeat` פירושו «רק ב-production»).
* **Sentry heartbeat** — שם המוניטור ב-Sentry Crons. משימה בלי heartbeat
  לא מתריעה כשהיא מפספסת ריצה.
* המשימות בשרת חיות בזיכרון של תהליך אחד. הפעלה מחדש של השרת מאפסת את
  המרווחים, ואין רישום של ריצה שהתפספסה בזמן שהשרת היה למטה.

משימה אחת יכולה לעשות כמה דברים: ה-tick היומי של `_run_followup_job` שולח גם
את מייל רעננות הדף החודשי ואת סיכום הדפים הישנים לאדמין. המפה מונה רישומים
במתזמן, לא כל פעולה שרצה בתוכם.

הפרטים על כל משימה (למה השעה הזאת, מה קורה בכישלון) נמצאים בהערות ליד
הרישום שלה, בקובץ שבעמודה «נרשמת ב».

<!-- BEGIN GENERATED: jobs-map (tests/test_meh3599_jobs_map.py) -->
### משימות בשרת (APScheduler)

| id | פונקציה | תזמון | נרשמת רק אם | Sentry heartbeat | נרשמת ב | מה היא עושה |
|---|---|---|---|---|---|---|
| `meh_2283_analytics_rollup_daily` | `_run_analytics_rollup_job` | cron `30 1 * * *` (UTC) | תמיד | analytics-rollup-daily | backend/app/startup.py · register_scheduler_jobs | MEH-2079 chunk B2 (MEH-2283): daily APScheduler tick that rolls every pending Israel day of raw producer analytics into producer_analytics_daily — [watermark + 1 .. yesterday], never today, never a day that already has a row. |
| `meh_2303_retention_purge_daily` | `_run_retention_purge_job` | cron `30 2 * * *` (UTC) | תמיד | retention-purge-daily | backend/app/startup.py · register_scheduler_jobs | MEH-2079 chunk C (MEH-2303): daily purge of every row past its window (docs/data/retention.tsv): raw analytics the roll-up already owns, alert_log, a closed lead's suggester (MEH-2638), old messages (MEH-4467), and the details of people and businesses with no account (MEH-4841). |
| `meh_2756_rescue_codes_digest` | `_run_rescue_digest_job` | כל 5 minutes | `settings.rescue_bags_enabled and _digest_enabled()` (app.config.settings, app.services.rescue_digest.digest_enabled) | rescue-codes-digest | backend/app/startup.py · register_scheduler_jobs | MEH-2756: 5-min tick that sends each due rescue offer's pickup codes to the business at pickup_start. |
| `meh_3079_weekly_owner_summary` | `_run_weekly_owner_summary_job` | cron `0 8 * * sun` (`WEEKLY_OWNER_SUMMARY_TZ`) | `summary_enabled()` (app.services.weekly_owner_summary.summary_enabled) | weekly-owner-summary | backend/app/startup.py · _register_weekly_owner_summary | The scheduled Sunday run (MEH-3079); the catch-up calls _send_weekly_owner_summary directly with the missed fire time. |
| `meh_3079_weekly_owner_summary_catchup` | `_send_weekly_owner_summary` | פעם אחת, אחרי עליית השרת | `summary_enabled()` (app.services.weekly_owner_summary.summary_enabled) and `catchup_due(now)` (app.services.weekly_owner_summary.catchup_due) | — | backend/app/startup.py · _register_weekly_owner_summary | MEH-3079: Sunday-morning weekly summary email to business owners. |
| `meh_3147_admin_pending_reminder_daily` | `_run_admin_pending_reminder_job` | cron `0 8 * * *` (`ADMIN_PENDING_REMINDER_TZ`) | תמיד | admin-pending-reminder-daily | backend/app/startup.py · register_scheduler_jobs | MEH-4148: the admin's morning digest at 08:00 Israel — everything deferred since the last one, plus businesses waiting 2+ business days. |
| `meh_3180_billing_month_daily` | `run_billing_month_job` | cron `20 9 * * *` (`BILLING_MONTH_TZ`) | תמיד | billing-month-daily | backend/app/services/billing_month.py · register_billing_month | Follow up on orders never marked (services/billing_unmarked_orders.py), then write, send and close the monthly summaries. |
| `meh_3180_billing_notice_daily` | `run_billing_notice_job` | cron `10 9 * * *` (`BILLING_NOTICE_TZ`) | תמיד | billing-notice-daily | backend/app/services/billing_notice.py · register_billing_notice | End the notices whose last day passed, remind the others, and tell the launch joiners whose reduced months are over, and everyone about a price change (services/billing_price_change.py). |
| `meh_3287_group_buy_expiry_daily` | `_run_group_buy_expiry_job` | cron `0 6 * * *` (UTC) | תמיד | group-buy-expiry-daily | backend/app/startup.py · register_scheduler_jobs | MEH-3287: close open group buys whose deadline passed below their minimum, and mail the participants and the business; MEH-4416: freeze the final price of funded groups with price tiers, and mail it; MEH-4406: end «בחירת העורכות» marks older than a year. |
| `meh_3296_product_orders` | `_run_product_order_jobs` | כל 2 minutes | `product_orders_enabled()` (app.services.product_order_guards.product_orders_enabled) | product-orders-tick | backend/app/startup.py · _register_product_order_job | MEH-3296: one 2-minute tick for on-site orders — expire the requests nobody answered, then send the messages that are due. |
| `meh_3312_registration_reminder_daily` | `run_registration_reminder_job` | cron `0 12,17,21 * * *` (`REGISTRATION_REMINDER_TZ`) | תמיד | registration-reminder-daily | backend/app/services/registration_reminders.py · register_registration_reminders | MEH-3312: the evening-before reminder to on-site registrants, the emails about workshops below their minimum, and the review request the evening after (MEH-4467). |
| `meh_3327_social_publish_noon` | `run_social_publish_job` | cron `*/15 12-14 * * *` (`PUBLISH_TZ`) | `is_production()` (app.services.outbound_guard.is_production) | social-publish-noon | backend/app/services/social_publisher.py · register_social_publisher | The scheduled job. |
| `meh_3332_job_staleness_check` | `_run_job_staleness_check` | כל 30 minutes | `_enabled()` (app.services.job_heartbeat._enabled) | — | backend/app/startup.py · _register_job_staleness_check | MEH-3332: every 30 minutes, report to Sentry (ops_alert, MEH-3705; email to the admin when Sentry is off) a registered @heartbeat job with no recent success. |
| `meh_3413_billing_start_signal_monthly` | `_run_billing_start_signal_job` | cron `0 5 1-3 * *` (UTC) | תמיד | billing-start-signal-monthly | backend/app/startup.py · register_scheduler_jobs | MEH-3413: early in the month, email the admin when the month that just ended reached the billing-start signal. |
| `meh_3535_email_outbox` | `_run_email_outbox_job` | כל 1 minutes | `not (settings.outbox_external_worker)` (app.config.settings) | email-outbox-tick | backend/app/startup.py · _register_outbox_jobs | MEH-3535: send the queued emails that are due (services/email_outbox). |
| `meh_3610_group_buy_pickup_reminder_daily` | `run_group_buy_pickup_reminder_job` | cron `0 12,17,21 * * *` (`GROUP_BUY_PICKUP_REMINDER_TZ`) | תמיד | group-buy-pickup-reminder-daily | backend/app/services/group_buy_pickup_reminder.py · register_pickup_reminders | MEH-3610: mail each participant of a funded group before its pickup. |
| `meh_3630_staging_weekly_reset` | `run` | cron `0 23 * * sat` (UTC) | `enabled()` | — | backend/app/services/staging_reset_job.py · register | One weekly wipe + re-seed of the staging DB, staging only (MEH-3630). |
| `meh_3702_rescue_morning_reminder` | `_run_rescue_morning_reminder_job` | cron `0 8 * * *` (`RESCUE_REMINDER_TZ`) | `settings.rescue_bags_enabled` (app.config.settings) | rescue-morning-reminder-daily | backend/app/startup.py · register_scheduler_jobs | MEH-3702: queue today's reminder emails. |
| `meh_3703_rescue_schedule_publish` | `_run_rescue_schedule_job` | cron `5 * * * *` (`RESCUE_SCHEDULE_TZ`) | `settings.rescue_bags_enabled` (app.config.settings) | rescue-schedule-publish-hourly | backend/app/startup.py · register_scheduler_jobs | MEH-3703: publish today's and tomorrow's routine bags. |
| `meh_3805_rescue_evening_reminder` | `_run_rescue_evening_reminder_job` | cron `0 20 * * *` (`RESCUE_REMINDER_TZ`) | `settings.rescue_bags_enabled` (app.config.settings) | rescue-evening-reminder-daily | backend/app/startup.py · register_scheduler_jobs | MEH-3805: queue tomorrow's early-window reminders. |
| `meh_3933_order_repeats` | `run_order_repeats` | cron `0 9-20 * * *` (`REPEAT_TZ`) | `product_orders_enabled()` (app.services.product_order_guards.product_orders_enabled) | order-repeats-hourly | backend/app/services/product_order_repeat_job.py · register_order_repeats | One pass. |
| `meh_3962_owner_orders_tomorrow` | `_run_owner_tomorrow_job` | cron `0 12,18,21 * * *` (`OWNER_TOMORROW_TZ`) | תמיד | owner-orders-tomorrow | backend/app/startup.py · register_scheduler_jobs | Fresh session per run; any exception is swallowed so the scheduler thread never dies. |
| `meh_4069_cart_reminders` | `run_cart_reminders` | cron `20 9-19 * * *` (`REMINDER_TZ`) | `product_orders_enabled()` (app.services.product_order_guards.product_orders_enabled) | cart-reminders-hourly | backend/app/services/cart_reminder_job.py · register_cart_reminders | Add the job while on-site ordering is on (PRODUCT_ORDERS_ENABLED). |
| `meh_4089_identity_scan_nightly` | `_run_identity_scan_job` | cron `15 3 * * *` (UTC) | תמיד | identity-scan-nightly | backend/app/startup.py · register_scheduler_jobs | MEH-4089: compare every business with every other one and email the admin the pairs not reported before. |
| `meh_4189_cloudinary_usage_alert` | `run_cloudinary_usage_check` | cron `0 9 * * *` (`ALERT_TZ`) | `is_production()` (app.services.outbound_guard.is_production) | cloudinary-usage-daily | backend/app/services/cloudinary_usage_alert.py · register_cloudinary_usage_check | The daily job. |
| `meh_4190_image_mirror_hourly` | `run_new_image_copies` | cron `10 * * * *` (`SWEEP_TZ`) | `is_production()` (app.services.outbound_guard.is_production) | image-mirror-hourly | backend/app/services/image_mirror.py · register_image_mirror_sweep | Copy images added to Cloudinary in the last hours to R2. |
| `meh_4190_image_mirror_sweep` | `run_image_mirror_sweep` | cron `30 3 * * *` (`SWEEP_TZ`) | `is_production()` (app.services.outbound_guard.is_production) | image-mirror-nightly | backend/app/services/image_mirror.py · register_image_mirror_sweep | Copy up to 400 missing images to R2, delete orphan copies, check size, and keep the site's Cloudinary transformations allowed (MEH-4190). |
| `meh_4210_holiday_campaigns` | `run_holiday_campaigns` | cron `5 10-19 * * *` (`CAMPAIGN_TZ`) | תמיד | holiday-campaigns-hourly | backend/app/services/holiday_campaigns_job.py · register_holiday_campaigns | — |
| `meh_4369_semantic_refresh` | `_run_semantic_refresh_job` | כל 60 minutes | `settings.gemini_api_key` (app.config.settings) | semantic-refresh-hourly | backend/app/startup.py · register_scheduler_jobs | MEH-4369: hourly re-embed of every business whose search document changed (services/semantic_search.py). |
| `meh_4399_request_photo_purge` | `run_request_photo_purge` | cron `0 4 * * sun` (`PURGE_TZ`) | `is_production()` (app.services.outbound_guard.is_production) | request-photo-purge-weekly | backend/app/services/request_photo_purge.py · register_request_photo_purge | The weekly job. |
| `meh_4406_document_expiry_daily` | `run_document_expiry_job` | cron `0 9 * * *` (`DOCUMENT_EXPIRY_TZ`) | תמיד | document-expiry-daily | backend/app/services/document_expiry_email.py · register_document_expiry | MEH-4406: email the owner 30 and 7 days before a licence or kashrut certificate expires. |
| `meh_4467_delivery_waitlist_daily` | `run_delivery_waitlist_catchup` | cron `20 10 * * *` (`WAITLIST_CATCHUP_TZ`) | תמיד | delivery-waitlist-daily | backend/app/services/delivery_waitlist.py · register_delivery_waitlist_catchup | MEH-4467: daily at 10:20 Israel. |
| `meh_4467_held_post_alerts` | `run_held_post_alerts` | cron `0,30 8-11 * * *` (`ISRAEL_TZ`) | תמיד | held-post-alerts-morning | backend/app/services/producer_posts.py · register_held_post_alerts | Send the alerts of updates posted at night, on Shabbat or a holiday. |
| `meh_4467_order_check` | `run_order_check` | cron `40 * * * *` (`ORDER_CHECK_TZ`) | `is_production() and product_orders_enabled()` (app.services.outbound_guard.is_production, app.services.product_order_guards.product_orders_enabled) | order-check-hourly | backend/app/services/product_order_practice.py · register_order_check | Add the job on the live site while on-site ordering is on. |
| `meh_4467_people_count_alert` | `run_people_count_check` | cron `20 9 * * mon` (`COUNT_TZ`) | `is_production()` (app.services.outbound_guard.is_production) | people-count-weekly | backend/app/services/people_count_alert.py · register_people_count_check | The weekly job. |
| `meh_4467_staff_invite_expiry_daily` | `run_staff_invite_expiry_job` | cron `30 9 * * *` (`STAFF_INVITE_EXPIRY_TZ`) | תמיד | staff-invite-expiry-daily | backend/app/services/staff_invite_expiry.py · register_staff_invite_expiry | MEH-4467: tell the owner that an invite to her staff lapsed unanswered. |
| `meh_4821_sheet_daily` | `run_sheet_daily_job` | cron `50 9 * * *` (`SHEET_DAILY_TZ`) | תמיד | sheet-daily | backend/app/services/catalog_daily.py · register_sheet_daily | MEH-4821: read every connected Google Sheet once a day. |
| `meh_509_pr2b_after_hours_watchdog` | `_run_watchdog_job` | כל 5 minutes | `settings.watchdog_enabled` (app.config.settings) | auto-reply-watchdog | backend/app/startup.py · register_scheduler_jobs | MEH-509 PR2b: 5-min after-hours watchdog tick. |
| `meh_539_onboarding_followups_daily` | `_run_followup_job` | cron `0 10 * * *` (UTC) | תמיד | onboarding-followups-daily | backend/app/startup.py · register_scheduler_jobs | MEH-539: daily APScheduler tick. |

### תזמונים ב-GitHub Actions (UTC)

| קובץ | workflow | cron | הערה בקובץ |
|---|---|---|---|
| `backup-restore-verify.yml` | Backup restore drill | `0 4 * * 1` | — |
| `codeql.yml` | CodeQL | `17 3 * * 0` | Sunday 03:17 UTC, the same weekly sweep Default setup ran |
| `dependency-audit.yml` | Dependency Audit | `0 3 * * 1` | — |
| `e2e.yml` | E2E Tests | `30 1 * * *` | nightly Chromium suite on staging (both modes); WebKit too when public |
| `e2e.yml` | E2E Tests | `30 2 * * 0` | PRIVATE MODE only: WebKit shadow run, weekly (Sunday) |
| `golden-path.yml` | Golden path | `0 4 * * 1` | — |
| `placeholder-search-cron.yml` | Placeholder search rot | `0 5 * * 0` | — |
| `post-deploy-checks.yml` | Post-deploy checks | `17 3 * * 0` | — |
| `pr-reconcile.yml` | PR reconcile (Linear) | `0 6 * * 0` | Sunday 06:00 UTC |
| `product-shots.yml` | Product pictures | `23 0 * * *` | — |
| `recurring-checks.yml` | Recurring checks | `40 4 * * 1` | weekly maintenance + traffic report reminder + checks tracker + slow tests + pictures of our screens, Monday 06:40 Israel (winter) |
| `recurring-checks.yml` | Recurring checks | `23 6 1 * *` | monthly: MCP version + reminder issue |
| `recurring-checks.yml` | Recurring checks | `23 7 2 1,4,7,10 *` | quarterly reminder issue |
| `recurring-checks.yml` | Recurring checks | `13 8 * * 0` | AI golden set on staging, Sunday 10:13 Israel (winter) |
| `recurring-checks.yml` | Recurring checks | `17 22 3 * *` | monthly mutation run (about 2 hours), the 4th, 00:17 Israel (winter) |
| `recurring-checks.yml` | Recurring checks | `37 1 * * 6` | functions that do the same job in other words, Saturday 03:37 Israel (winter), up to 5 hours the first time |
| `recurring-checks.yml` | Recurring checks | `17 5 * * *` | daily: green PRs to staging that are not in the merge queue + the live site compared with itself, 07:17 Israel (winter) |
| `recurring-checks.yml` | Recurring checks | `37 3 * * 2` | random requests to the API + passive scan of the live site, Tuesday 05:37 Israel (winter) |
| `release-check.yml` | Release check | `37 * * * *` | — |
| `stale-pr-runs.yml` | Reclaim stale PR checks | `23 * * * *` | — |
| `stale.yml` | Stale PR sweep | `0 6 * * *` | daily 06:00 UTC |
| `uptime.yml` | Uptime probe | `*/30 * * * *` | — |
<!-- END GENERATED -->
