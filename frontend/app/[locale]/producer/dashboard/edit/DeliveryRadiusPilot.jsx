// @ts-check
"use client";

import { useEffect, useId, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import Button from "@/components/ui/Button";
import Input from "@/components/ui/Input";
import { numberFormat } from "@/lib/intl-cache";
import { PILOT_MIN_RADIUS_METERS, PILOT_MAX_RADIUS_METERS, radiusCoverage } from "@/lib/delivery-radius-coverage";

const METERS_PER_KM = 1_000;
// Illustrative points, not business addresses or measured precision.
const DEMO_ORIGIN = { lat: 32, lon: 34, accuracyMeters: 10 };
const DEMO_TARGET = { lat: 32.0048, lon: 34, accuracyMeters: 10 };
const GPS_TIMEOUT_MS = 12_000;
const EMPTY = { lat: "", lon: "", accuracyMeters: "" };
// Public navigation pin from MadaTech's “How to Get Here” page. The published
// point is not an accuracy measurement. The preview will not assume a value.
const LANDMARK = { lat: "32.80955060", lon: "34.99568310", accuracyMeters: "" };

/** @param {string} value */
function numeric(value) {
  const normalized = value.trim().replace(",", ".");
  return /^[-+.0-9]+$/.test(normalized) ? Number(normalized) : Number.NaN;
}

/** @param {typeof EMPTY} fields */
function parsePoint(fields) {
  const lat = numeric(fields.lat);
  const lon = numeric(fields.lon);
  const accuracy = numeric(fields.accuracyMeters);
  if (!Number.isFinite(lat) || Math.abs(lat) > 90 ||
      !Number.isFinite(lon) || Math.abs(lon) > 180) return null;
  return { lat, lon, accuracyMeters: Number.isFinite(accuracy) && accuracy > 0 ? accuracy : null };
}

/** @param {{ keyName: "anchor"|"target", value: typeof EMPTY, onChange: (point: typeof EMPTY) => void }} props */
function PointFields({ keyName, value, onChange }) {
  const t = useTranslations("dashboard.producer.delivery_radius_pilot");
  const locations = useTranslations("settings.locations.form");
  const labels = { lat: locations("lat_label"), lon: locations("lng_label"), accuracyMeters: t("accuracyMeters") };
  const fields = /** @type {const} */ (["lat", "lon", "accuracyMeters"]);
  return (
    <fieldset className="min-w-0 space-y-2">
      <legend className="text-sm font-medium text-text">{t(keyName)}</legend>
      <div className="grid grid-cols-2 gap-2">
        {fields.map((field) => (
          <div key={field} className={field === "accuracyMeters" ? "col-span-2" : ""}>
            <Input
              size="sm"
              label={labels[field]}
              inputMode="decimal"
              dir="ltr"
              autoComplete="off"
              spellCheck={false}
              value={value[field]}
              onChange={(e) => onChange({ ...value, [field]: e.target.value })}
            />
          </div>
        ))}
      </div>
    </fieldset>
  );
}

/** @param {{ meters: number, state?: "inside"|"outside"|"edge"|"unknown", distance?: number|null, bearing?: number|null }} props */
function CoverageDiagram({ meters, state, distance, bearing }) {
  const diagramId = useId();
  const t = useTranslations("dashboard.producer.delivery_radius_pilot");
  const radial = distance == null ? null : Math.min(87, distance / meters * 52);
  return (
    <svg viewBox="0 0 220 180" role="img" aria-label={t("diagram")}
      className="w-full max-w-80 self-center rounded-lg border border-border bg-surface text-primary">
      <defs>
        <pattern id={diagramId} width="18" height="18" patternUnits="userSpaceOnUse">
          <path d="M18 0H0v18" fill="none" stroke="currentColor" opacity=".13" />
        </pattern>
      </defs>
      <rect width="220" height="180" fill={`url(#${diagramId})`} />
      <circle cx="110" cy="90" r="52" fill="currentColor" fillOpacity=".1" stroke="currentColor" strokeWidth="2" />
      <circle cx="110" cy="90" r="6" fill="currentColor" />
      {radial != null && bearing != null && state && state !== "unknown" && (
        <circle data-testid="radius-test-point" cx={110 + radial * Math.sin(bearing)}
          cy={90 - radial * Math.cos(bearing)} r="5" fill="currentColor"
          stroke="white" strokeWidth="2" />
      )}
    </svg>
  );
}

/** @param {{lat:number,lon:number}|null} from @param {{lat:number,lon:number}|null} to */
function sampleBearing(from, to) {
  if (!from || !to) return null;
  const rad = Math.PI / 180;
  const a = from.lat * rad;
  const b = to.lat * rad;
  const delta = (to.lon - from.lon) * rad;
  return Math.atan2(Math.sin(delta) * Math.cos(b),
    Math.cos(a) * Math.sin(b) - Math.sin(a) * Math.cos(b) * Math.cos(delta));
}

function RadiusPreview() {
  const t = useTranslations("dashboard.producer.delivery_radius_pilot");
  const locale = useLocale();
  const [anchor, setAnchor] = useState(EMPTY);
  const [target, setTarget] = useState(EMPTY);
  const [meters, setMeters] = useState(METERS_PER_KM);
  const [demo, setDemo] = useState(false);
  const [checked, setChecked] = useState(false);
  const [gps, setGps] = useState(/** @type {{lat:number,lon:number,accuracyMeters:number|null}|null} */ (null));
  const [gpsStatus, setGpsStatus] = useState("");
  const request = useRef(0);
  const rangeId = useId();
  useEffect(() => () => { request.current += 1; }, []);

  const origin = demo ? DEMO_ORIGIN : parsePoint(anchor);
  const sample = demo ? DEMO_TARGET : gps || parsePoint(target);
  const outcome = checked ? radiusCoverage(origin, sample, meters) : null;
  const kilometers = numberFormat(locale, { maximumFractionDigits: 2 });
  const rangeValue = t("km", { value: kilometers.format(meters / METERS_PER_KM) });

  function locate() {
    setDemo(false);
    const token = ++request.current;
    setGps(null);
    setChecked(false);
    setGpsStatus("locating");
    if (!navigator.geolocation) {
      setGpsStatus("unsupported");
      return;
    }
    navigator.geolocation.getCurrentPosition(({ coords }) => {
      if (request.current !== token) return;
      setGps({
        lat: coords.latitude,
        lon: coords.longitude,
        accuracyMeters: coords.accuracy,
      });
      setGpsStatus("located");
      setChecked(true);
    }, (error) => {
      if (request.current === token) setGpsStatus(error.code === 1 ? "denied" : "locate_error");
    }, { enableHighAccuracy: true, timeout: GPS_TIMEOUT_MS, maximumAge: 0 });
  }

  return (
    <div className="mt-3 flex flex-col gap-4">
      <p className="text-sm text-fg-muted">{t("privacy")}</p>
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" variant="outlined" size="sm" onClick={() => {
          request.current += 1;
          setGps(null);
          setGpsStatus("");
          setMeters(METERS_PER_KM);
          setDemo(true);
          setChecked(true);
        }}>{t("runDemo")}</Button>
        {demo && <p className="text-xs text-fg-muted">{t("demoNotice")}</p>}
      </div>
      <PointFields keyName="anchor" value={anchor} onChange={(value) => {
        if (demo) { setDemo(false); setChecked(false); }
        setAnchor(value);
      }} />
      <Button type="button" variant="outlined" size="sm" onClick={() => {
        if (demo) { setDemo(false); setChecked(false); }
        setAnchor(LANDMARK);
      }}>{t("example")}</Button>
      <div>
        <label htmlFor={rangeId} className="block text-sm font-medium text-text">
          {t("radius")} <span className="ms-1" aria-hidden="true">{rangeValue}</span>
        </label>
        <input type="range" id={rangeId} dir="ltr" min={PILOT_MIN_RADIUS_METERS} max={PILOT_MAX_RADIUS_METERS} step="250" value={meters}
          aria-valuetext={rangeValue} onChange={(e) => setMeters(Number(e.target.value))}
          className="min-h-11 w-full accent-primary" />
        <p className="text-xs text-fg-muted">{t("straight_line")}</p>
      </div>
      <CoverageDiagram meters={meters} state={outcome?.state} distance={outcome?.distanceMeters}
        bearing={sampleBearing(origin, sample)} />
      <PointFields keyName="target" value={target} onChange={(value) => {
        request.current += 1;
        setDemo(false);
        setTarget(value);
        setGps(null);
        setGpsStatus("");
        setChecked(false);
      }} />
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="primary" size="sm" disabled={!parsePoint(anchor) || !parsePoint(target)}
          onClick={() => {
            request.current += 1;
            setDemo(false);
            setGps(null);
            setGpsStatus("");
            setChecked(true);
          }}>
          {t("test")}
        </Button>
        <Button type="button" variant="outlined" size="sm" disabled={!parsePoint(anchor) || gpsStatus === "locating"} onClick={locate}>
          {t("locate")}
        </Button>
      </div>
      <div role="status" aria-live="polite" className="text-sm text-fg-muted">
        {gpsStatus && <p>{t(gpsStatus)}</p>}
        {outcome && (
          <p className="font-medium text-text">
            {t(outcome.state)}
            {outcome.distanceMeters != null &&
              ` · ${t("km", { value: kilometers.format(outcome.distanceMeters / METERS_PER_KM) })}`}
          </p>
        )}
      </div>
    </div>
  );
}

/** @param {{ entryLabel?: string }} props */
export default function DeliveryRadiusPilot({ entryLabel } = {}) {
  const t = useTranslations("dashboard.producer.delivery_radius_pilot");
  const panelId = useId();
  const heading = useRef(/** @type {HTMLHeadingElement | null} */ (null));
  const trigger = useRef(/** @type {HTMLButtonElement | null} */ (null));
  const [open, setOpen] = useState(false);
  const enabled = process.env.NEXT_PUBLIC_DELIVERY_RADIUS_PILOT_ENABLED === "true";

  useEffect(() => {
    if (open && enabled) heading.current?.focus();
  }, [open, enabled]);

  function close() {
    setOpen(false);
    trigger.current?.focus();
  }

  if (!enabled) return null;
  return (
    <section className="mb-4 rounded-lg border border-border bg-surface p-3">
      <Button ref={trigger} type="button" size="sm" variant="outlined" aria-expanded={open}
        aria-controls={panelId} onClick={open ? close : () => setOpen(true)}>
        {open ? t("close") : (entryLabel || t("heading"))}
      </Button>
      <div id={panelId} hidden={!open} onKeyDown={(event) => {
        if (event.key !== "Escape" || event.defaultPrevented) return;
        event.preventDefault();
        event.stopPropagation();
        close();
      }}>
        {open && (
          <>
            <h4 ref={heading} tabIndex={-1} className="mt-3 text-sm font-semibold text-text focus-visible:outline-primary">
              {t("heading")}
            </h4>
            <RadiusPreview />
          </>
        )}
      </div>
    </section>
  );
}
