/**
 * Module:   orval.config.js
 * Purpose:  Generate Zod RESPONSE schemas from the committed OpenAPI artifact
 *           (backend/openapi.json) into frontend/lib/generated/, so the seven
 *           MEH-826/901/902/766/1412/1704/1719 field-stripping recurrences stop
 *           being a thing a human has to remember.
 * Touches:  reads ../backend/openapi.json, writes lib/generated/ ONLY. That
 *           folder is not committed (MEH-4440): scripts/postinstall.mjs runs
 *           this config on every install, Vercel and CI included.
 * Does NOT: touch lib/schemas.js or lib/api-schemas.js, and does NOT generate a
 *           client, hooks, mocks, or REQUEST-side schemas — see below. Since
 *           MEH-1748 Phase 2 the app parses responses with this output only
 *           (through lib/api-responses.js and direct imports).
 * Related:  backend/openapi.json (the reviewable contract this derives from),
 *           scripts/checks/openapi-codegen-drift-guard.sh (the CI drift gate),
 *           docs/audits/codegen-phase1-comparison.md (why orval, and what the
 *           generated schemas do and do not cover).
 * History:  MEH-1748 Phase 1 (Sapir's 14/08 ruling — adopt, in two phases).
 *
 * WHY RESPONSE-ONLY
 *   Sapir's ruling scopes codegen to the RESPONSE side of workflow rule 19 and
 *   leaves the request side (GeoSearchSchema, CoordSchema, LocationInputSchema)
 *   hand-written on purpose. Generating params/query/body anyway would emit
 *   hundreds of schemas nothing will ever be authorised to consume — noise in
 *   every future drift diff, for zero evidence value. `generate` below is the
 *   mechanical expression of that scope.
 *
 * WHY variant: 'mini'
 *   Zod Mini + pure annotations, so unimported schemas can leave the bundle
 *   entirely. MEH-1751 refuted the spike's esbuild-proxy bundle number; `mini`
 *   is the tool-level answer to the 6,066-line concern the spike raised. The
 *   measured delta is in the comparison report (Phase 1, 0 B — nothing imported
 *   it then); the Phase 2 cutover numbers are in lib/api-responses.js.
 *
 * WHY version: 4 (pinned, not 'auto')
 *   'auto' infers the target from whichever `zod` resolves in package.json, so
 *   a dependency bump would silently rewrite every generated file and red the
 *   drift gate for a reason unrelated to the contract. Pinning makes the output
 *   a function of the spec alone. The repo is on zod ^4.4.3 (package.json), so
 *   this pin agrees with reality today and will fail loudly rather than drift
 *   if that ever stops being true.
 */
// defineConfig is orval's documented typed wrapper (an identity function); it
// also makes the orval dependency visible to knip (MEH-4489).
const { defineConfig } = require("orval");
const { join } = require("node:path");

module.exports = defineConfig({
  api: {
    // MEH-4467: one file per operation, so a page downloads only the schemas it
    // reads (scripts/split-generated.mjs says why orval's own modes don't).
    hooks: { afterAllFilesWrite: `node "${join(__dirname, "scripts/split-generated.mjs")}"` },
    input: {
      // The COMMITTED artifact, never a live URL: the spec is the reviewable
      // contract and generation must be reproducible offline, in CI, with no
      // backend running. Same reasoning as producer_contract_snapshot.json.
      target: "../backend/openapi.json",
    },
    output: {
      target: "./lib/generated/api.zod.js",
      client: "zod",
      // One file: scripts/split-generated.mjs cuts it per operation afterwards.
      // orval's own splits go by tag, so a page would still get a whole tag.
      mode: "single",
      fileExtension: ".js",
      override: {
        zod: {
          version: 4,
          variant: "mini",
          // MEH-1748: accept a datetime with NO timezone too. The backend
          // serialises naive DB columns without an offset (production
          // GET /producers/{id}: created_at "2026-11-11T13:49:10.726940",
          // updated_at "…Z" — measured 20/11), and with `offset` alone every
          // such response failed the generated schema. The hand-written
          // schemas accepted any string, so this is still stricter than them.
          dateTimeOptions: { offset: true, local: true },
          generate: {
            response: true,
            param: false,
            query: false,
            header: false,
            body: false,
          },
        },
      },
    },
  },
});
