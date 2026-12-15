import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { ProductSearchEmpty } from "@/components/public/ProductSearch";

// MEH-3200 placement audit: the «nothing found» line repeats the visitor's own
// search, up to 60 characters (the field's maxLength) and maybe with no space.
// It must break where it cannot fit, or it runs off a 390px business page.
const translate = (key, values) => (values ? `${key}:${values.query}` : key);
vi.mock("next-intl", () => ({ useTranslations: () => translate }));

// The search field's maxLength.
const MAX_QUERY = 60;

describe("ProductSearchEmpty", () => {
  it("repeats the trimmed query and lets a spaceless one wrap", () => {
    const long = "x".repeat(MAX_QUERY);
    render(<ProductSearchEmpty query={`  ${long} `} onClear={() => {}} />);
    const line = screen.getByTestId("product-search-empty-text");
    expect(line.textContent).toBe(`search_empty:${long}`);
    expect(line.className).toContain("[overflow-wrap:anywhere]");
  });
});
