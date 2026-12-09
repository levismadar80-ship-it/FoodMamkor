// @ts-check
/**
 * Module:   motion-features
 * Purpose:  framer-motion's animation features, as their own chunk. A
 *           `motion.*` element bundles them into whatever imports it; an `m.*`
 *           element inside `<LazyMotion features={loadMotionFeatures}>` draws
 *           at once and gets them after the page has loaded (MEH-4277).
 * Does NOT: pick which components animate. framer-motion documents this as
 *           "Reduce bundle size" (LazyMotion + m).
 */
import { domAnimation } from "framer-motion";

export default domAnimation;
