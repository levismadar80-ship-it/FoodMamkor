// @ts-check
// MEH-4605: the page below reads its id with useParams(), so it renders per
// request. Why: lib/per-request-layout.js.
export { default } from "@/lib/per-request-layout";
