import FloatingShadow, { FLOATING_ICON } from "@/components/ui/FloatingShadow";
import { MapPin, X } from "@phosphor-icons/react";
import { Rows } from "./_rows";

const ROW = { display: "flex", gap: 12, isolation: "isolate" };
const BOX = { display: "grid", placeItems: "center", width: 48, height: 48 };

/** Floats on a phone only; from `md` up the shape has no fill and no shadow. */
export default { title: "FloatingShadow" };
export const States = {
  render: () => (
    <Rows states={{
      "a round button": (
        <div style={ROW}>
          <FloatingShadow as="button" type="button" aria-label="קרוב אליי" className="group" style={BOX}><MapPin size={24} className={FLOATING_ICON} aria-hidden="true" /></FloatingShadow>
        </div>
      ),
      "two side by side": (
        <div style={ROW}>
          <FloatingShadow as="button" type="button" aria-label="קרוב אליי" className="group" style={BOX}><MapPin size={24} className={FLOATING_ICON} aria-hidden="true" /></FloatingShadow>
          <FloatingShadow as="button" type="button" aria-label="סגירה" className="group" style={BOX}><X size={24} className={FLOATING_ICON} aria-hidden="true" /></FloatingShadow>
        </div>
      ),
    }} />
  ),
};
