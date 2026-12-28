// @ts-check
/**
 * Module:   channel-icons
 * Purpose:  The one icon of each contact channel, so a business's Instagram,
 *           TikTok or order form looks the same on its page, on the map card
 *           and in the owner's form.
 * Does NOT: build links (lib/contact-method.js) or name channels (messages).
 * Related:  app/[locale]/producer/[id]/components/ContactCard.jsx ·
 *           app/[locale]/map/components/MapPickedCardExtras.jsx ·
 *           components/ContactChannelFields.jsx ·
 *           app/[locale]/producer/dashboard/edit/page.js
 * History:  MEH-4564 — four files each kept their own list, and one had
 *           drifted to another icon for the order form (Sapir 23/12: «להשתמש
 *           במה שקיים ולא לעשות כפילות»).
 */
import {
  CalendarCheck,
  EnvelopeSimple,
  FacebookLogo,
  Globe,
  InstagramLogo,
  Megaphone,
  Phone,
  Receipt,
  TiktokLogo,
  WhatsappLogo,
} from "@phosphor-icons/react";

export const CHANNEL_ICONS = {
  whatsapp: WhatsappLogo,
  phone: Phone,
  instagram: InstagramLogo,
  website: Globe,
  email: EnvelopeSimple,
  facebook: FacebookLogo,
  tiktok: TiktokLogo,
  external_order: Receipt,
  reservation: CalendarCheck,
  // MEH-3585: the business's updates link, never the WhatsApp logo.
  whatsapp_group: Megaphone,
};
