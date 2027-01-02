import { describe, expect, it } from "vitest";
import { buildFooterPlacementsForPages } from "@/components/contracts/SignaturePlacementEditor";

function assertInBounds(fields, pageCount) {
  for (const f of fields) {
    expect(f.page_number).toBeGreaterThanOrEqual(1);
    expect(f.page_number).toBeLessThanOrEqual(pageCount);
    expect(f.x_pct).toBeGreaterThanOrEqual(0);
    expect(f.y_pct).toBeGreaterThanOrEqual(0);
    expect(f.x_pct + f.width_pct).toBeLessThanOrEqual(100.01);
    expect(f.y_pct + f.height_pct).toBeLessThanOrEqual(100.01);
    // Placed in footer area (bottom 25% of page)
    expect(f.y_pct).toBeGreaterThanOrEqual(75);
  }
}

describe("buildFooterPlacementsForPages", () => {
  it.each([1, 5, 30, 50])("generates footer boxes on every page of a %i-page document", (n) => {
    const pages = Array.from({ length: n }, () => ({ width: 612, height: 792 }));
    const fields = buildFooterPlacementsForPages(pages);
    expect(fields).toHaveLength(n * 2); // internal + external party per page
    assertInBounds(fields, n);
    for (let p = 1; p <= n; p += 1) {
      const pf = fields.filter((f) => f.page_number === p);
      expect(pf.map((x) => x.party_role).sort()).toEqual(["counterparty", "internal"]);
    }
  });

  it("handles mixed portrait, landscape, A4, and tiny pages safely within bounds", () => {
    const pages = [
      { width: 612, height: 792 },   // Letter portrait
      { width: 792, height: 612 },   // Letter landscape
      { width: 595, height: 842 },   // A4 portrait
      { width: 842, height: 595 },   // A4 landscape
      { width: 250, height: 320 },   // Tiny custom page
    ];
    const fields = buildFooterPlacementsForPages(pages);
    expect(fields).toHaveLength(10);
    assertInBounds(fields, 5);
    // Internal stays on left, external stays on right on every page
    for (let p = 1; p <= 5; p += 1) {
      const intBox = fields.find((f) => f.page_number === p && f.party_role === "internal");
      const extBox = fields.find((f) => f.page_number === p && f.party_role === "counterparty");
      expect(intBox.x_pct).toBeLessThan(extBox.x_pct);
    }
  });

  it("assigns unique IDs across all generated boxes", () => {
    const pages = Array.from({ length: 50 }, () => ({ width: 612, height: 792 }));
    const fields = buildFooterPlacementsForPages(pages);
    expect(new Set(fields.map((f) => f.id)).size).toBe(fields.length);
  });
});
