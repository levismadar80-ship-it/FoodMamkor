/** What the code under test left in the browser's storage under `key`, or null. @param {string} key */
// eslint-disable-next-line no-restricted-syntax -- a test reading back what was saved draws nothing, so no page can move
export const stored = (key) => localStorage.getItem(key);
