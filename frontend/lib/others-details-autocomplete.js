// @ts-check
/**
 * The autocomplete value for a field that holds SOMEONE ELSE'S email or phone
 * (an invited staff member, a lead, a recommended business, a business's
 * contact number), so the browser does not offer the signed-in person's own
 * saved one there.
 *
 * Why not `autocomplete="off"`: Chrome ignores "off" for contact autofill
 * (since 2014), so the person's own email/phone still pops up. A token that is
 * neither "on"/"off" nor in the HTML spec's autofill field-name list is not
 * recognised, and Chrome then skips its type=email/tel heuristic for that
 * field. Safari is not controlled by this and is out of scope.
 *
 * Never use a spec field name here ("email", "tel", "on", "off"). One constant,
 * so the whole app changes together if browsers move.
 * Sources: adamsilver.io/blog/stopping-chrome-from-ignoring-autocomplete-off,
 * dev.to/leonardofaria/disabling-autofill-in-chrome-368k.
 */
export const OTHERS_DETAILS_AUTOCOMPLETE = "off-others-details";
