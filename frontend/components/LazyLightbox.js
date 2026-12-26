// @ts-check
/**
 * Module:   LazyLightbox
 * Purpose:  The one way to put the full-screen photo viewer on a page: its
 *           code is fetched when somebody opens a photo, not with the page.
 *           Until MEH-4467 ImageGallery fetched it lazily while three other
 *           files on the same business page imported it directly, which put it
 *           back in the first load.
 * Does NOT: draw anything itself, or change the viewer (components/Lightbox.jsx).
 * Related:  components/Lightbox.jsx · lib/optional-chunk.js ·
 *           eslint.config.mjs (a direct import of Lightbox fails)
 * History:  MEH-4467 (creation).
 */
import dynamic from "next/dynamic";
import { optionalChunk } from "@/lib/optional-chunk";

const LazyLightbox = dynamic(optionalChunk(() => import("./Lightbox"), "Lightbox"), { ssr: false });

export default LazyLightbox;
