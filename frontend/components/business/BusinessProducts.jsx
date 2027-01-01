// @ts-check
"use client";
/**
 * Module:   BusinessProducts
 * Purpose:  A business's products outside its own page (under a recipe), drawn
 *           by the business page's own two shapes: photos when every product
 *           has one, rows otherwise. Shows, never orders.
 */
import ProductPhotoGrid, { photoGridFits } from "@/app/[locale]/producer/[id]/components/ProductPhotoGrid";
import ProductListRow from "@/app/[locale]/producer/[id]/components/ProductListRow";

const NONE = new Set();

/** @param {{ products: any[], producerId: string, hrefFor: (product: any) => string }} props
 * hrefFor: where a product opens, its window on the business page */
export default function BusinessProducts({ products, producerId, hrefFor }) {
  const shared = { orderCart: null, hrefFor, producerId, inPreview: false, mostOrdered: NONE, sharedEstimates: [] };
  if (photoGridFits(products)) return <ProductPhotoGrid products={products} alone={products.length === 1} {...shared} />;
  const anyPhoto = products.some((p) => p.image_url);
  return (
    <div className="border-t border-border">
      {products.map((p) => (
        <ProductListRow key={p.id} product={p} canOrder={false} anyPhoto={anyPhoto} photoFailed={false} onPhotoFail={() => {}} {...shared} />
      ))}
    </div>
  );
}
