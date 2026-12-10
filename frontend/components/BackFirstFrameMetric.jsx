// @ts-check
/**
 * Module:   BackFirstFrameMetric
 * Purpose:  MEH-4167 — installs the «Back to first frame» metric
 *           (lib/back-first-frame.js) once per page load and sends each reading
 *           to PostHog as `back_first_frame` (consent-gated in trackEvent).
 * Does NOT: render anything.
 */
"use client";

import { useEffect } from "react";
import { installBackFirstFrame } from "@/lib/back-first-frame";
import { trackEvent } from "@/lib/analytics";

export default function BackFirstFrameMetric() {
  useEffect(() => installBackFirstFrame(window, (props) => trackEvent("back_first_frame", props)), []);
  return null;
}
