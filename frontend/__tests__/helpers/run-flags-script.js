import { PREHYDRATION_FLAGS_SCRIPT } from "@/lib/prehydration-flags-inline";

/** Runs the script in <head> that sets the html flags before the first paint. */
export const runFlagsScript = () => new Function(PREHYDRATION_FLAGS_SCRIPT)();
