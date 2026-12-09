/**
 * Module:   _admin-order-settings
 * Purpose:  The answer of GET /admin/producers/{id}/order-settings as staging
 *           and production give it (on-site ordering on, a business that never
 *           saved settings: backend/app/routers/product_orders.py `_defaults`),
 *           for specs that open the admin edit page with a stubbed backend.
 * Does NOT: model ordering switched off. That answer is a 404, and the alcohol
 *           panel (components/admin/AdminAlcoholPanel.jsx) then vanishes about
 *           a second after load, which the load guard reads as a layout shift
 *           when it lands after the test scrolled (MEH-3872, CLS 0.218).
 * History:  MEH-3872 (creation; both admin edit specs stubbed the 404 before).
 */
export const ADMIN_ORDER_SETTINGS_DEFAULTS = {
  // A uuid, as the response schema reads it; the route's own id is in the path.
  producer_id: "00000000-0000-4000-8000-000000000077",
  enabled: false,
  auto_confirm: false,
  auto_confirm_slot_cap: null,
  cancel_cutoff_hours: 24,
  shabbat_observant: false,
  min_order_agorot: null,
  slot_minutes: 30,
  lead_time_hours: 24,
  time_mode: "slots",
  horizon_days: 14,
  alcohol_licensed: false,
  business_id_number: null,
} as const;
