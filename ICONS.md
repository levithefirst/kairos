# Kairos icons

Source files: `web/src/icons/*.svg`, inlined by `web/src/ui/Icon.tsx` so `currentColor` works.

## Origin

Spec from the redesign brief ("precise instrument"): 24 px grid, 1.5 px stroke, square caps, sharp 1 px corner
radius, minimal detail. Fitted to the product: hairline UI, 2 px control radius, one amber accent, no second tone.

## Rules (viewBox units)

- Canvas `0 0 24 24`. Live area 2.25 to 21.75. Shown at 16 px (beside small text) and 20 px (buttons, accordion).
- Construction: stroked paths, `stroke-width="1.5"`, `stroke-linecap="square"`, `stroke-linejoin="miter"`, `fill="none"` on the root.
- Pixel snap for 16 px: straight horizontal and vertical strokes sit on 0.75 + 1.5n (0.75, 2.25 ... 20.25, 21.75),
  so each lands on one device pixel at 16 px. A centred stroke therefore sits on 11.25, not 12; extents stay
  balanced about 12 where the shape allows. The plus is symmetric about its crossing (11.25, 3.75 to 18.75), so the
  accordion can rotate its vertical bar onto the horizontal one; it sits 0.5 px up and left at 16 px.
- Corners: miter joins. Closed rectangles (copy) use a 1 unit corner radius.
- Tones: one colour only, `currentColor`. No opacity tones.
- Dots: a 1.5 x 1.5 filled square (`rect`, `stroke="none"`), never a zero-length path.
- Diagonal strokes that meet a corner stop 0.75 short of it so the square cap does not poke out (arrow-up-right).
- Body fill: only alert (triangle) and copy (front sheet) have a fillable body; all open lines set `fill="none"`.
  The product does not fill icons today.

## Set

arrow-right, arrow-up-right (external link), alert, swap (rebalance), close, plus (accordion; the vertical bar
rotates to make the minus), copy, check.

## Decisions

- Swap (two opposite arrows) stands for a rebalance, not a circular "refresh": the vault trades one token for the other.
- The status dot (in band, live) is a CSS dot, not an icon.
- No chain or wallet logos are drawn. Use official marks if any are ever needed.
- Neighbors for new icons: arrow-right, alert, copy.
