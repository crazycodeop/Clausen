/**
 * Content-aware structural alignment for visual PDF comparison.
 *
 * Aligns reading-order text lines across all pages of two PDF documents using
 * Longest Common Subsequence (LCS) ordering so repeated identical text is
 * matched by sequence & context rather than blind string lookup.
 *
 * Separates every visual region into one of:
 *   - "content"      : added, removed, or modified text
 *   - "formatting"   : same text with changed font/size/color/style pixels
 *   - "layout_shift" : identical text & identical ink pixels, only displaced (Δx, Δy, or cross-page)
 *   - "unchanged"    : identical text, position, and ink pixels
 *   - "uncertain"    : non-text visual difference (borders, shading, images, drawings)
 */

const MOVE_TOLERANCE_PX = 3.0;
const FONT_SIZE_TOLERANCE_PT = 0.35;
const PIXEL_DELTA_THRESHOLD = 32;
const SHIFT_MATCH_RADIUS_PX = 2;

export function normalizeLineText(str) {
  return String(str || "")
    .replace(/\u00a0/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function colorDiff(r1, g1, b1, r2, g2, b2) {
  return Math.max(Math.abs(r1 - r2), Math.abs(g1 - g2), Math.abs(b1 - b2));
}

/**
 * Extract ordered reading-order text lines with viewport bounding boxes and
 * dominant font metadata from a loaded PDF.js page.
 */
export async function extractPageLines(pdfDoc, pageNumber, scale = 1.0) {
  const page = await pdfDoc.getPage(pageNumber);
  const viewport = page.getViewport({ scale });
  const textContent = await page.getTextContent({ normalizeWhitespace: false });
  const styles = textContent.styles || {};

  // Convert each PDF.js text item into top-left viewport coordinates
  const rawItems = [];
  for (const item of textContent.items || []) {
    const str = item.str || "";
    if (!str.trim()) continue;
    const tx = item.transform; // [a, b, c, d, e, f]
    if (!tx || tx.length < 6) continue;

    // Multiply PDF item transform by viewport transform
    const vt = viewport.transform;
    const x = vt[0] * tx[4] + vt[2] * tx[5] + vt[4];
    const yBaseline = vt[1] * tx[4] + vt[3] * tx[5] + vt[5];
    const fontHeight = Math.max(
      1,
      Math.hypot(tx[0], tx[1]) * scale,
      Math.hypot(tx[2], tx[3]) * scale,
      (item.height || 0) * scale
    );
    const width = Math.max(1, (item.width || 0) * scale);
    const yTop = yBaseline - fontHeight * 0.85;
    const fontFamily = styles[item.fontName]?.fontFamily || item.fontName || "";
    const fontSizePt = Math.max(1, Math.hypot(tx[2], tx[3]) || item.height || 0);

    rawItems.push({
      str,
      x,
      y: yTop,
      yBaseline,
      w: width,
      h: fontHeight * 1.15,
      fontName: item.fontName || "",
      fontFamily,
      fontSizePt,
    });
  }

  // Group items sharing a baseline into lines (preserving horizontal reading order)
  rawItems.sort((a, b) => {
    const dy = a.yBaseline - b.yBaseline;
    if (Math.abs(dy) > 3.5 * scale) return dy;
    return a.x - b.x;
  });

  const groups = [];
  for (const it of rawItems) {
    const last = groups[groups.length - 1];
    const tol = Math.max(3.0, Math.min(it.h, last?.refH || it.h) * 0.45);
    if (last && Math.abs(it.yBaseline - last.yBaseline) <= tol) {
      last.items.push(it);
      last.refH = Math.max(last.refH, it.h);
    } else {
      groups.push({ yBaseline: it.yBaseline, refH: it.h, items: [it] });
    }
  }

  const lines = [];
  for (let gi = 0; gi < groups.length; gi += 1) {
    const g = groups[gi];
    g.items.sort((a, b) => a.x - b.x);
    let text = "";
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    let maxFontPt = 0;
    const fontSet = new Set();
    let prevRight = null;

    for (const it of g.items) {
      if (prevRight !== null && it.x - prevRight > Math.max(1.5, it.fontSizePt * 0.16 * scale)) {
        if (!text.endsWith(" ") && !it.str.startsWith(" ")) text += " ";
      }
      text += it.str;
      minX = Math.min(minX, it.x);
      minY = Math.min(minY, it.y);
      maxX = Math.max(maxX, it.x + it.w);
      maxY = Math.max(maxY, it.y + it.h);
      maxFontPt = Math.max(maxFontPt, it.fontSizePt);
      if (it.fontFamily || it.fontName) fontSet.add(it.fontFamily || it.fontName);
      prevRight = it.x + it.w;
    }

    const normText = normalizeLineText(text);
    if (!normText) continue;

    lines.push({
      id: `p${pageNumber}_l${gi}`,
      page: pageNumber,
      order: lines.length,
      text: text.trim(),
      normText,
      x: minX,
      y: minY,
      w: Math.max(1, maxX - minX),
      h: Math.max(1, maxY - minY),
      fontSizePt: Number(maxFontPt.toFixed(2)),
      fonts: [...fontSet].sort().join("|"),
    });
  }

  return {
    pageNumber,
    width: viewport.width,
    height: viewport.height,
    lines,
  };
}

/**
 * Compute ordered alignment pairs (iFrom, jTo) between two line sequences using
 * LCS (with Myers-style bounded fallback for very large documents).
 * Preserves sequential order so repeated identical lines never cross-match.
 */
export function alignLinesSequentially(fromLines, toLines) {
  const n = fromLines.length;
  const m = toLines.length;
  if (n === 0 || m === 0) return { pairs: [], unmatchedFrom: fromLines.map((_, i) => i), unmatchedTo: toLines.map((_, j) => j) };

  // Strip common prefix/suffix first to keep DP tiny even on large contracts
  let p = 0;
  const pairs = [];
  while (p < n && p < m && fromLines[p].normText === toLines[p].normText) {
    pairs.push([p, p]);
    p += 1;
  }
  let sFrom = n - 1;
  let sTo = m - 1;
  const suffix = [];
  while (sFrom >= p && sTo >= p && fromLines[sFrom].normText === toLines[sTo].normText) {
    suffix.push([sFrom, sTo]);
    sFrom -= 1;
    sTo -= 1;
  }

  const midN = sFrom - p + 1;
  const midM = sTo - p + 1;
  const midPairs = [];

  if (midN > 0 && midM > 0) {
    if (midN * midM <= 400000) {
      // Exact LCS DP over remaining middle slice
      const cols = midM + 1;
      const dp = new Uint16Array((midN + 1) * cols);
      for (let i = midN - 1; i >= 0; i -= 1) {
        const a = fromLines[p + i].normText;
        const row = i * cols;
        const nextRow = (i + 1) * cols;
        for (let j = midM - 1; j >= 0; j -= 1) {
          if (a === toLines[p + j].normText) {
            dp[row + j] = dp[nextRow + j + 1] + 1;
          } else {
            const down = dp[nextRow + j];
            const right = dp[row + j + 1];
            dp[row + j] = down >= right ? down : right;
          }
        }
      }
      let i = 0;
      let j = 0;
      while (i < midN && j < midM) {
        if (fromLines[p + i].normText === toLines[p + j].normText) {
          midPairs.push([p + i, p + j]);
          i += 1;
          j += 1;
        } else if (dp[(i + 1) * cols + j] >= dp[i * cols + j + 1]) {
          i += 1;
        } else {
          j += 1;
        }
      }
    } else {
      // Greedy forward window match for gigantic documents (order-preserving)
      let jCursor = 0;
      for (let i = 0; i < midN; i += 1) {
        const a = fromLines[p + i].normText;
        const limit = Math.min(midM, jCursor + 80);
        for (let j = jCursor; j < limit; j += 1) {
          if (a === toLines[p + j].normText) {
            midPairs.push([p + i, p + j]);
            jCursor = j + 1;
            break;
          }
        }
      }
    }
  }

  suffix.reverse();
  const allPairs = [...pairs, ...midPairs, ...suffix];
  const matchedFrom = new Set(allPairs.map(([i]) => i));
  const matchedTo = new Set(allPairs.map(([, j]) => j));
  const unmatchedFrom = [];
  const unmatchedTo = [];
  for (let i = 0; i < n; i += 1) if (!matchedFrom.has(i)) unmatchedFrom.push(i);
  for (let j = 0; j < m; j += 1) if (!matchedTo.has(j)) unmatchedTo.push(j);

  return { pairs: allPairs, unmatchedFrom, unmatchedTo };
}

/**
 * Compare the rendered bitmap of a matched line in canvasA against its
 * translated position in canvasB. Returns true if ink visually matches
 * (accounting for subpixel anti-aliasing), false if color/weight/style changed.
 */
export function compareAlignedLinePixels(imgA, wA, hA, boxA, imgB, wB, hB, boxB) {
  const pad = 2;
  const x0A = Math.max(0, Math.floor(boxA.x) - pad);
  const y0A = Math.max(0, Math.floor(boxA.y) - pad);
  const x0B = Math.max(0, Math.floor(boxB.x) - pad);
  const y0B = Math.max(0, Math.floor(boxB.y) - pad);
  const bw = Math.min(Math.ceil(Math.max(boxA.w, boxB.w)) + pad * 2, wA - x0A, wB - x0B);
  const bh = Math.min(Math.ceil(Math.max(boxA.h, boxB.h)) + pad * 2, hA - y0A, hB - y0B);

  if (bw <= 2 || bh <= 2) return { matches: true, diffRatio: 0, colorDelta: 0 };

  let diffCount = 0;
  let inkPixels = 0;
  let sumRA = 0, sumGA = 0, sumBA = 0, cntA = 0;
  let sumRB = 0, sumGB = 0, sumBB = 0, cntB = 0;

  for (let dy = 0; dy < bh; dy += 1) {
    const rowA = (y0A + dy) * wA;
    const rowB = (y0B + dy) * wB;
    for (let dx = 0; dx < bw; dx += 1) {
      const iA = (rowA + x0A + dx) * 4;
      const iB = (rowB + x0B + dx) * 4;
      const r1 = imgA[iA], g1 = imgA[iA + 1], b1 = imgA[iA + 2];
      const r2 = imgB[iB], g2 = imgB[iB + 1], b2 = imgB[iB + 2];
      const inkA = r1 < 230 || g1 < 230 || b1 < 230;
      const inkB = r2 < 230 || g2 < 230 || b2 < 230;
      if (inkA) { sumRA += r1; sumGA += g1; sumBA += b1; cntA += 1; }
      if (inkB) { sumRB += r2; sumGB += g2; sumBB += b2; cntB += 1; }
      if (!inkA && !inkB) continue;
      inkPixels += 1;

      if (colorDiff(r1, g1, b1, r2, g2, b2) <= PIXEL_DELTA_THRESHOLD) continue;

      // Subpixel shift match within ±SHIFT_MATCH_RADIUS_PX
      let foundNear = false;
      for (let sy = -SHIFT_MATCH_RADIUS_PX; sy <= SHIFT_MATCH_RADIUS_PX && !foundNear; sy += 1) {
        const ny = y0B + dy + sy;
        if (ny < 0 || ny >= hB) continue;
        const nrow = ny * wB;
        for (let sx = -SHIFT_MATCH_RADIUS_PX; sx <= SHIFT_MATCH_RADIUS_PX; sx += 1) {
          const nx = x0B + dx + sx;
          if (nx < 0 || nx >= wB) continue;
          const ni = (nrow + nx) * 4;
          if (colorDiff(r1, g1, b1, imgB[ni], imgB[ni + 1], imgB[ni + 2]) <= PIXEL_DELTA_THRESHOLD) {
            foundNear = true;
            break;
          }
        }
      }
      if (!foundNear) diffCount += 1;
    }
  }

  // Mean ink RGB delta catches genuine color changes (e.g. #1F1E1C -> #FF8000) cleanly
  // while ignoring harmless subpixel anti-aliasing on large bold headings like "Agreement".
  let colorDelta = 0;
  if (cntA > 0 && cntB > 0) {
    colorDelta = colorDiff(
      sumRA / cntA, sumGA / cntA, sumBA / cntA,
      sumRB / cntB, sumGB / cntB, sumBB / cntB
    );
  }
  const ratio = inkPixels > 0 ? diffCount / inkPixels : 0;
  const colorChanged = colorDelta >= 28;
  const shapeChanged = diffCount >= 12 && ratio >= 0.14;
  return {
    matches: !(colorChanged || shapeChanged),
    diffRatio: ratio,
    diffCount,
    colorDelta: Math.round(colorDelta),
  };
}

/**
 * Match OOXML formatting snippets strictly (never matching tiny substrings like "pt" inside "accept").
 */
function lineHasKnownFormatSnippet(lineText, formatSnippets) {
  if (!formatSnippets || formatSnippets.length === 0) return false;
  const low = lineText.toLowerCase().trim();
  if (!low) return false;
  return formatSnippets.some((sn) => {
    const s = String(sn || "").toLowerCase().trim();
    if (!s) return false;
    // Exact full-line match always valid (even for short cells like "CLN", "PT", "GL")
    if (low === s) return true;
    // Longer snippets (>= 12 chars) may match as whole phrase
    if (s.length >= 12 && low.includes(s)) return true;
    return false;
  });
}

/**
 * Classify aligned document lines across ALL pages into content, formatting,
 * layout_shift, or unchanged records. Pure function for deterministic testing.
 */
export function classifyAlignedLines(fromLines, toLines, options = {}) {
  const {
    moveTolerancePx = MOVE_TOLERANCE_PX,
    pixelVerifier = null, // optional (fromLine, toLine) => { matches, diffRatio }
    formatSnippets = [],
  } = options;

  const { pairs, unmatchedFrom, unmatchedTo } = alignLinesSequentially(fromLines, toLines);
  const classifications = [];
  let formattingCount = 0;
  let layoutShiftCount = 0;
  let unchangedCount = 0;

  for (const [i, j] of pairs) {
    const a = fromLines[i];
    const b = toLines[j];
    const dx = Number((b.x - a.x).toFixed(1));
    const dy = Number((b.y - a.y).toFixed(1));
    const pageMoved = a.page !== b.page;
    const moved = pageMoved || Math.abs(dx) > moveTolerancePx || Math.abs(dy) > moveTolerancePx;

    const fontChanged =
      Math.abs((a.fontSizePt || 0) - (b.fontSizePt || 0)) > FONT_SIZE_TOLERANCE_PT ||
      (a.fonts && b.fonts && a.fonts !== b.fonts);

    let pixelStyleChanged = false;
    let colorChangedReason = "";
    if (pixelVerifier) {
      const pxRes = pixelVerifier(a, b);
      if (pxRes && pxRes.matches === false) {
        pixelStyleChanged = true;
        if ((pxRes.colorDelta || 0) >= 28) {
          colorChangedReason = "Font color changed";
        }
      }
    }
    const ooxmlMatched = lineHasKnownFormatSnippet(b.normText, formatSnippets);

    // Trust pixel ink + font metrics first; never mark an identical unchanged paragraph as formatting
    if (fontChanged || pixelStyleChanged || (ooxmlMatched && !pixelVerifier)) {
      formattingCount += 1;
      const reasonParts = [];
      if (fontChanged) reasonParts.push(`Size ${a.fontSizePt}pt → ${b.fontSizePt}pt`);
      if (colorChangedReason) reasonParts.push(colorChangedReason);
      if (reasonParts.length === 0) reasonParts.push("Direct color or style change");
      classifications.push({
        type: "formatting",
        from: a,
        to: b,
        dx,
        dy,
        pageMoved,
        reason: reasonParts.join(" · "),
      });
    } else if (moved) {
      layoutShiftCount += 1;
      classifications.push({
        type: "layout_shift",
        from: a,
        to: b,
        dx,
        dy,
        pageMoved,
        reason: pageMoved
          ? `Moved from P${a.page} → P${b.page}`
          : `Shifted ${dy > 0 ? "↓" : "↑"}${Math.abs(Math.round(dy))}px${Math.abs(dx) > moveTolerancePx ? `, ${dx > 0 ? "→" : "←"}${Math.abs(Math.round(dx))}px` : ""}`,
      });
    } else {
      unchangedCount += 1;
      classifications.push({ type: "unchanged", from: a, to: b, dx, dy, pageMoved: false });
    }
  }

  for (const i of unmatchedFrom) {
    classifications.push({ type: "content_removed", from: fromLines[i], to: null });
  }
  for (const j of unmatchedTo) {
    classifications.push({ type: "content_added", from: null, to: toLines[j] });
  }

  return {
    classifications,
    summary: {
      contentRemoved: unmatchedFrom.length,
      contentAdded: unmatchedTo.length,
      formattingChanged: formattingCount,
      layoutShifted: layoutShiftCount,
      unchanged: unchangedCount,
    },
  };
}

/**
 * Check if a pixel rectangle (x, y, w, h) overlaps any rect in `rects` (with pad).
 */
export function rectOverlapsAny(x, y, w, h, rects, pad = 3) {
  for (const r of rects) {
    if (
      x < r.x + r.w + pad &&
      x + w > r.x - pad &&
      y < r.y + r.h + pad &&
      y + h > r.y - pad
    ) {
      return true;
    }
  }
  return false;
}
