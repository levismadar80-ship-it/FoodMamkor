// @ts-check
/**
 * Module:   about-duo
 * Purpose:  The two listed businesses whose photos stand on /about. In a
 *           module of its own, so the server page can ask whether each one is
 *           still listed and the client page can draw them.
 * Does NOT: hold their names; the credit line's words are in the messages
 *           (about.consumer.img.duo_credit).
 * Related:  app/[locale]/about/page.js · app/[locale]/about/AboutClient.jsx
 * History:  22/12/2026 (creation, Sapir: photos of businesses on /about)
 */

// Each src is a site-owned COPY under about/ of the business's own gallery
// upload (its context.source says which), because the business's own asset is
// destroyed when the owner replaces it (MEH-375) and /about would show a
// broken image. Swapping a photo means a new copy, then the src, the slug and
// the he/en credit names together.
export const DUO_REAR = {
  src: "https://res.cloudinary.com/dfzpscjks/image/upload/v1797957639/about/business-meshek-24.jpg",
  slug: "meshek-24",
};
export const DUO_FRONT = {
  src: "https://res.cloudinary.com/dfzpscjks/image/upload/v1797961164/about/business-meshek-dvir.jpg",
  slug: "meshek-dvir-kfar-netter",
};
