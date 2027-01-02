import { describe, expect, it } from "vitest";
import {
  alignLinesSequentially,
  classifyAlignedLines,
  compareAlignedLinePixels,
} from "@/lib/visualAlignment";

function mkLine(page, text, x, y, w = 200, h = 14, fontSizePt = 11, fonts = "Helvetica") {
  return {
    id: `p${page}_${y}`,
    page,
    text,
    normText: text.replace(/\s+/g, " ").trim(),
    x,
    y,
    w,
    h,
    fontSizePt,
    fonts,
  };
}

function makeBitmap(w, h, drawFn) {
  const data = new Uint8ClampedArray(w * h * 4).fill(255); // white canvas
  if (drawFn) drawFn(data, w, h);
  return data;
}

describe("Content-aware visual alignment", () => {
  it("1. Table font size increase shifts paragraphs below -> formatting for table, layout_shift for paragraphs", () => {
    const fromLines = [
      mkLine(1, "Client | CLN", 50, 120, 180, 12, 9.5),
      mkLine(1, "Fee | INR 999991", 50, 140, 180, 12, 9.5),
      mkLine(1, "1. Scope of Work", 50, 220, 240, 14, 11),
      mkLine(1, "Unchanged paragraph below table.", 50, 245, 260, 14, 11),
    ];
    const toLines = [
      mkLine(1, "Client | CLN", 50, 120, 210, 16, 12),
      mkLine(1, "Fee | INR 999991", 50, 148, 210, 16, 12),
      mkLine(1, "1. Scope of Work", 50, 255, 240, 14, 11),
      mkLine(1, "Unchanged paragraph below table.", 50, 280, 260, 14, 11),
    ];

    const res = classifyAlignedLines(fromLines, toLines, {
      pixelVerifier: () => ({ matches: true }),
    });
    expect(res.summary.contentAdded).toBe(0);
    expect(res.summary.contentRemoved).toBe(0);
    expect(res.summary.formattingChanged).toBe(2);
    expect(res.summary.layoutShifted).toBe(2);
    expect(
      res.classifications.filter((c) => c.type === "layout_shift").map((c) => c.to.normText)
    ).toEqual(["1. Scope of Work", "Unchanged paragraph below table."]);
  });

  it("2. Table row height change shifts content down -> layout_shift only", () => {
    const fromLines = [mkLine(1, "Row A", 50, 100), mkLine(1, "Footer clause", 50, 200)];
    const toLines = [mkLine(1, "Row A", 50, 100), mkLine(1, "Footer clause", 50, 232)];
    const res = classifyAlignedLines(fromLines, toLines, {
      pixelVerifier: () => ({ matches: true }),
    });
    expect(res.summary.formattingChanged).toBe(0);
    expect(res.summary.layoutShifted).toBe(1);
    expect(res.summary.unchanged).toBe(1);
  });

  it("3. Font color change with identical text & position -> formatting via pixel verification", () => {
    const w = 80;
    const h = 24;
    const box = { x: 10, y: 4, w: 40, h: 12 };
    const imgDark = makeBitmap(w, h, (d) => {
      for (let y = 6; y < 14; y += 1) {
        for (let x = 12; x < 48; x += 1) {
          const i = (y * w + x) * 4;
          d[i] = 0x1f; d[i + 1] = 0x1e; d[i + 2] = 0x1c; d[i + 3] = 255;
        }
      }
    });
    const imgOrange = makeBitmap(w, h, (d) => {
      for (let y = 6; y < 14; y += 1) {
        for (let x = 12; x < 48; x += 1) {
          const i = (y * w + x) * 4;
          d[i] = 0xff; d[i + 1] = 0x80; d[i + 2] = 0x00; d[i + 3] = 255;
        }
      }
    });
    const px = compareAlignedLinePixels(imgDark, w, h, box, imgOrange, w, h, box);
    expect(px.matches).toBe(false);

    const fromLines = [mkLine(1, "INR 999991", box.x, box.y, box.w, box.h, 11)];
    const toLines = [mkLine(1, "INR 999991", box.x, box.y, box.w, box.h, 11)];
    const res = classifyAlignedLines(fromLines, toLines, {
      pixelVerifier: (a, b) => compareAlignedLinePixels(imgDark, w, h, a, imgOrange, w, h, b),
    });
    expect(res.summary.formattingChanged).toBe(1);
    expect(res.summary.contentAdded).toBe(0);
    expect(res.summary.layoutShifted).toBe(0);
  });

  it("4. Shifted identical dark text compares equal after translation (no false color diff)", () => {
    const w = 80;
    const h = 60;
    const boxA = { x: 10, y: 6, w: 40, h: 12 };
    const boxB = { x: 10, y: 36, w: 40, h: 12 }; // shifted down 30px!
    const imgA = makeBitmap(w, h, (d) => {
      for (let y = 8; y < 16; y += 1) {
        for (let x = 12; x < 48; x += 1) {
          const i = (y * w + x) * 4;
          d[i] = 20; d[i + 1] = 24; d[i + 2] = 31; d[i + 3] = 255;
        }
      }
    });
    const imgB = makeBitmap(w, h, (d) => {
      for (let y = 38; y < 46; y += 1) {
        for (let x = 12; x < 48; x += 1) {
          const i = (y * w + x) * 4;
          d[i] = 20; d[i + 1] = 24; d[i + 2] = 31; d[i + 3] = 255;
        }
      }
    });
    const px = compareAlignedLinePixels(imgA, w, h, boxA, imgB, w, h, boxB);
    expect(px.matches).toBe(true);
  });

  it("5 & 6. Insert or remove paragraph classifies only the added/removed line as content", () => {
    const a = [mkLine(1, "Intro", 50, 100), mkLine(1, "Closing", 50, 140)];
    const b = [
      mkLine(1, "Intro", 50, 100),
      mkLine(1, "New indemnity clause", 50, 140),
      mkLine(1, "Closing", 50, 180),
    ];
    const ins = classifyAlignedLines(a, b, { pixelVerifier: () => ({ matches: true }) });
    expect(ins.summary.contentAdded).toBe(1);
    expect(ins.summary.contentRemoved).toBe(0);
    expect(ins.summary.layoutShifted).toBe(1);
    expect(ins.summary.unchanged).toBe(1);

    const rem = classifyAlignedLines(b, a, { pixelVerifier: () => ({ matches: true }) });
    expect(rem.summary.contentRemoved).toBe(1);
    expect(rem.summary.contentAdded).toBe(0);
    expect(rem.summary.layoutShifted).toBe(1);
  });

  it("7. Repeated identical lines stay aligned in sequence order", () => {
    const a = [
      mkLine(1, "Agreed", 50, 100),
      mkLine(1, "Section 1", 50, 140),
      mkLine(1, "Agreed", 50, 180),
    ];
    const b = [
      mkLine(1, "Agreed", 50, 100),
      mkLine(1, "Inserted", 50, 130),
      mkLine(1, "Section 1", 50, 170),
      mkLine(1, "Agreed", 50, 210),
    ];
    const { pairs } = alignLinesSequentially(a, b);
    expect(pairs).toEqual([
      [0, 0],
      [1, 2],
      [2, 3],
    ]);
  });

  it("8. Cross-page displacement classifies as layout_shift with pageMoved=true", () => {
    const a = [mkLine(1, "Signature Block", 50, 720)];
    const b = [mkLine(2, "Signature Block", 50, 80)];
    const res = classifyAlignedLines(a, b, { pixelVerifier: () => ({ matches: true }) });
    expect(res.summary.contentAdded).toBe(0);
    expect(res.summary.layoutShifted).toBe(1);
    expect(res.classifications[0].pageMoved).toBe(true);
    expect(res.classifications[0].reason).toContain("P1 → P2");
  });

  it("9. Identical documents with tiny <=2px jitter classify as unchanged", () => {
    const a = [mkLine(1, "Term: 12 months", 50, 100)];
    const b = [mkLine(1, "Term: 12 months", 51, 101.5)];
    const res = classifyAlignedLines(a, b, { pixelVerifier: () => ({ matches: true }) });
    expect(res.summary.unchanged).toBe(1);
    expect(res.summary.layoutShifted).toBe(0);
    expect(res.summary.formattingChanged).toBe(0);
    expect(res.summary.contentAdded).toBe(0);
  });
});
