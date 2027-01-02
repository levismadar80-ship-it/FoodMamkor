import { LABEL, surfaceLook } from "@/components/ui/surface-look";
// @ts-check
export default function CategoryTag({ category }) {
  return (
    <span className={`${surfaceLook("cream", "round", "none")} ${LABEL.md} gap-1 text-muted`}>
      <span>{category.name}</span>
    </span>
  );
}
