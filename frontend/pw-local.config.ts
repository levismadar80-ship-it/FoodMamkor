import base from "./playwright.config";
const exe = { launchOptions: { executablePath: "/opt/pw-browsers/chromium" } };
export default { ...{}, use: { ...base.use, video: "off" }, ...base, projects: (base.projects ?? []).map((p) => ({ ...p, use: { ...p.use, ...exe, video: "off", trace: "off" } })) };
