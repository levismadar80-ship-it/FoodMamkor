import { Card, Link } from "@/components/ui";
import Avatar, { AVATAR_TONES } from "@/components/ui/Avatar";
import { BusinessCardActionSurface, BusinessCardPhoto } from "@/components/ui/BusinessCardMedia";
import BusinessHeartGlyph from "@/components/ui/BusinessHeartGlyph";
import CardRail from "@/components/ui/CardRail";
import ProductThumb from "@/components/ui/ProductThumb";
import RatingCompact from "@/components/ui/RatingCompact";
import { each, Rows } from "./_rows";

export default { title: "Pictures, and cards in a row" };
const PHOTO = "/og-image.jpg";
/** @param {number} n */
const cards = (n) => Array.from({ length: n }, (_, i) => <Card key={i}><Link href="/producers">מאפיית הכפר {i + 1}</Link></Card>);

export const People = {
  render: () => (
    <Rows states={{
      ...Object.fromEntries([20, 28, 34, 48, 80].map((size) => [`letter ${size}`, <Avatar key={size} name="רות לוי" size={size} />])),
      ...each("tone", AVATAR_TONES, (tone) => <Avatar name="רות לוי" size={48} tone={tone} />),
      photo: <Avatar name="רות לוי" src={PHOTO} size={48} />,
      "a logo, not cropped": <Avatar name="מהמקור" src="/logo.svg" size={64} fit="contain" />,
      "no name": <Avatar size={48} />,
    }} />
  ),
};
export const Products = {
  render: () => (
    <Rows states={{
      "product photo": <ProductThumb src={PHOTO} name="חלה" className="h-20 w-20" px={80} />,
      "product without a photo": <ProductThumb name="חלה" className="h-20 w-20" px={80} />,
      "photo that does not load": <ProductThumb src="/no-such-photo.jpg" name="חלה" className="h-20 w-20" px={80} />,
      "business photo and its heart": (
        <div style={{ position: "relative", height: 160 }}>
          <BusinessCardPhoto className="absolute inset-0 bg-cover" style={{ backgroundImage: `url(${PHOTO})` }} />
          <BusinessCardActionSurface hasPhoto className="absolute top-2 end-2"><BusinessHeartGlyph filled /></BusinessCardActionSurface>
        </div>
      ),
      "heart, empty": <BusinessHeartGlyph filled={false} />,
      "heart, full": <BusinessHeartGlyph filled />,
      rating: <RatingCompact avg={4.6} count={12} />,
      "rating, small": <RatingCompact avg={5} count={1} size="xs" />,
    }} />
  ),
};
export const Rail = {
  render: () => (
    <Rows states={{
      "one card": <CardRail fill>{cards(1)}</CardRail>,
      "two cards": <CardRail fill>{cards(2)}</CardRail>,
      "three cards": <CardRail>{cards(3)}</CardRail>,
      "more than fit": <CardRail>{cards(8)}</CardRail>,
    }} />
  ),
};
