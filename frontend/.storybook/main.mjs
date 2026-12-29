// @ts-check
import { fileURLToPath } from "node:url";
import { mergeConfig, transformWithOxc } from "vite";

// next.config.js will not load without a server address. The parts ask no server, and a request made by mistake must fail.
process.env.NEXT_PUBLIC_API_URL ||= "http://localhost:1";

/** About 55 of our files hold JSX in a `.js` file; Vite reads the ending. The same step as vitest.config.js. */
const jsxInJs = {
  name: "jsx-in-js",
  enforce: /** @type {const} */ ("pre"),
  /** @param {string} code @param {string} id */
  async transform(code, id) {
    const [file] = id.split("?");
    if (!file.endsWith(".js") || file.includes("/node_modules/")) return null;
    return transformWithOxc(code, id, { lang: "jsx", jsx: { runtime: "automatic" } }).then((r) => ({ code: r.code, map: r.map }), () => null);
  },
};

/** The shared parts in every state. For development only: `next build` never reads this folder. */
export default {
  stories: ["../stories/**/*.stories.jsx"],
  addons: ["@storybook/addon-a11y"],
  framework: "@storybook/nextjs-vite",
  staticDirs: ["../public"],
  core: { disableTelemetry: true, disableWhatsNewNotifications: true },
  typescript: { reactDocgen: false },
  /** @param {import("vite").InlineConfig} config */
  viteFinal: (config) => mergeConfig(config, {
    plugins: [jsxInJs],
    resolve: { alias: { "@": fileURLToPath(new URL("..", import.meta.url)).replace(/\/$/, "") } },
  }),
};
