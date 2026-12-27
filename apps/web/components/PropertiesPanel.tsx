import { ReactNode, useState } from "react";
import { AlignCenter, AlignLeft, AlignRight, CaseSensitive, CodeXml, Palette, Pencil } from "lucide-react";
import {
  BG_FILLS,
  DEFAULT_BG_FILL,
  FONT_FAMILIES,
  FONT_SIZES,
  FontFamily,
  FontSizes,
  PanelState,
  Sloppiness,
  STROKE_COLOURS,
  STROKE_WIDTHS,
  StrokeEdge,
  StrokeStyle,
  StrokeWidth,
  TextAlign,
} from "@/types/types";

// icon per font family, shown instead of the text label in the font-family row —
// Pencil doubles as both the pencil *tool* icon and the "hand-drawn" *font* icon
// (the same reuse CollabyDraw's own icon map makes), disambiguated by context
const FONT_FAMILY_ICONS: Record<FontFamily, ReactNode> = {
  "hand-drawn": <Pencil className="w-4 h-4" />,
  sans: <CaseSensitive className="w-4 h-4" />,
  code: <CodeXml className="w-4 h-4" />,
};

// a line that gets wobblier per level — draws the effect itself instead of using an icon
const SLOPPINESS_ICON_PATHS: Record<Sloppiness, string> = {
  architect: "M2 10 L18 10",
  artist: "M2 12 C6 8, 12 14, 18 9",
  cartoonist: "M2 14 C4 4, 8 18, 11 9 S16 5, 18 12",
};

const TEXT_ALIGN_ICONS: Record<TextAlign, ReactNode> = {
  left: <AlignLeft className="w-4 h-4" />,
  center: <AlignCenter className="w-4 h-4" />,
  right: <AlignRight className="w-4 h-4" />,
};

// top-right style panel for the selected shape / current tool / open text editor.
// Below md it would cover most of the canvas, so it opens from a palette button as a card above the
// toolbar (CollabyDraw's MobileCommandBar idea)
export function PropertiesPanel({
  panel,
  onFontFamilyChange,
  onFontSizeChange,
  onTextAlignChange,
  onStrokeColorChange,
  onStrokeWidthChange,
  onStrokeStyleChange,
  onBgFillChange,
  onStrokeEdgeChange,
  onSloppinessChange,
}: {
  panel: PanelState | null;
  onFontFamilyChange: (f: FontFamily) => void;
  onFontSizeChange: (s: number) => void;
  onTextAlignChange: (a: TextAlign) => void;
  onStrokeColorChange: (c: string) => void;
  onStrokeWidthChange: (w: number) => void;
  onStrokeStyleChange: (s: StrokeStyle) => void;
  onBgFillChange: (c: string) => void;
  onStrokeEdgeChange: (e: StrokeEdge) => void;
  onSloppinessChange: (s: Sloppiness) => void;
}) {
  const [open, setOpen] = useState(false); // small screens only; from md up the panel always shows
  // deselecting closes it, so the next selection doesn't start half covered
  if (!panel && open) setOpen(false);

  if (!panel) return null;
  const text = panel.text;
  return (
    <>
    <button
      type="button"
      title="Styles"
      aria-label="Styles"
      aria-expanded={open}
      onClick={() => setOpen((o) => !o)}
      onMouseDown={(e) => e.preventDefault()} // keep the text editor focused, like the panel below
      className={`fixed right-4 bottom-[calc(5.25rem+var(--keyboard-inset,0px))] flex h-9 w-10 items-center justify-center rounded-lg text-white select-none md:hidden ${
        open ? "bg-indigo-500" : "bg-neutral-800"
      }`}
    >
      <Palette className="h-5 w-5" />
    </button>
    <div
      // pinned top-right below the Share button(s), like tldraw's style panel; bg = tldraw's dark --color-panel
      className={`fixed right-4 z-10 overflow-y-auto overscroll-contain rounded-lg border border-white/5 bg-[hsl(235,6.8%,13.5%)] p-3 text-white shadow-lg shadow-black/40 max-md:bottom-[calc(8.25rem+var(--keyboard-inset,0px))] max-md:max-h-[max(8rem,calc(100dvh-13rem-var(--keyboard-inset,0px)))] max-md:grid-cols-[auto_auto] max-md:items-center max-md:gap-x-4 max-md:gap-y-2 md:top-16 md:flex md:max-h-[calc(100dvh-8rem)] md:w-fit md:flex-col md:gap-1.5 ${
        open ? "max-md:grid" : "max-md:hidden"
      }`}
      onMouseDown={(e) => e.preventDefault()}
    >
      <span className="text-xs text-gray-400">Stroke</span>
      <div className="flex gap-1.5">
        {STROKE_COLOURS.map((c) => (
          <button
            key={c}
            title={c}
            onClick={() => onStrokeColorChange(c)}
            style={{ backgroundColor: c }}
            className={`h-8 w-8 rounded-md md:h-6 md:w-6 border-2 transition-all ${
              panel.strokeColor === c ? "border-blue-400 scale-110" : "border-neutral-700"
            }`}
          />
        ))}
      </div>

      {panel.strokeWidth !== undefined && (
        <>
          <span className="text-xs text-gray-400">Stroke width</span>
          <div className="flex gap-1.5">
            {(Object.keys(STROKE_WIDTHS) as StrokeWidth[]).map((p) => (
              <button
                key={p}
                title={p}
                onClick={() => onStrokeWidthChange(STROKE_WIDTHS[p])}
                className={`flex h-8 w-8 items-center justify-center rounded-md border transition-colors ${
                  panel.strokeWidth === STROKE_WIDTHS[p]
                    ? "border-blue-400 bg-blue-500/20 text-blue-300"
                    : "border-transparent bg-neutral-700 text-gray-200 hover:bg-neutral-600"
                }`}
              >
                <div className="w-4 rounded-full bg-current" style={{ height: `${STROKE_WIDTHS[p] * 2}px` }} />
              </button>
            ))}
          </div>
        </>
      )}

      {panel.strokeStyle !== undefined && (
        <>
          <span className="text-xs text-gray-400">Stroke style</span>
          <div className="flex gap-1.5">
            {(["solid", "dashed", "dotted"] as StrokeStyle[]).map((s) => (
              <button
                key={s}
                title={s}
                onClick={() => onStrokeStyleChange(s)}
                className={`flex h-8 w-8 items-center justify-center rounded-md border transition-colors ${
                  panel.strokeStyle === s
                    ? "border-blue-400 bg-blue-500/20 text-blue-300"
                    : "border-transparent bg-neutral-700 text-gray-200 hover:bg-neutral-600"
                }`}
              >
                <div className="w-4" style={{ borderTopWidth: 2, borderTopStyle: s, borderColor: "currentColor" }} />
              </button>
            ))}
          </div>
        </>
      )}

      {panel.bgFill !== undefined && (
        <>
          <span className="text-xs text-gray-400">Background</span>
          <div className="flex gap-1.5">
            {BG_FILLS.map((c) => (
              <button
                key={c}
                title={c === DEFAULT_BG_FILL ? "Transparent" : c}
                onClick={() => onBgFillChange(c)}
                style={
                  c === DEFAULT_BG_FILL
                    ? { backgroundImage: "repeating-conic-gradient(#555 0% 25%, #333 0% 50%)", backgroundSize: "8px 8px" }
                    : { backgroundColor: c }
                }
                className={`h-8 w-8 rounded-md md:h-6 md:w-6 border-2 transition-all ${
                  panel.bgFill === c ? "border-blue-400 scale-110" : "border-neutral-700"
                }`}
              />
            ))}
          </div>
        </>
      )}

      {panel.strokeEdge !== undefined && (
        <>
          <span className="text-xs text-gray-400">Edges</span>
          <div className="flex gap-1.5">
            {(["sharp", "round"] as StrokeEdge[]).map((e) => (
              <button
                key={e}
                title={e}
                onClick={() => onStrokeEdgeChange(e)}
                className={`flex h-8 w-8 items-center justify-center rounded-md border transition-colors ${
                  panel.strokeEdge === e
                    ? "border-blue-400 bg-blue-500/20 text-blue-300"
                    : "border-transparent bg-neutral-700 text-gray-200 hover:bg-neutral-600"
                }`}
              >
                <div className="h-4 w-4 border-2 border-current" style={{ borderRadius: e === "round" ? 4 : 0 }} />
              </button>
            ))}
          </div>
        </>
      )}

      {panel.sloppiness !== undefined && (
        <>
          <span className="text-xs text-gray-400">Sloppiness</span>
          <div className="flex gap-1.5">
            {(["architect", "artist", "cartoonist"] as Sloppiness[]).map((s) => (
              <button
                key={s}
                title={s}
                onClick={() => onSloppinessChange(s)}
                className={`flex h-8 w-8 items-center justify-center rounded-md border transition-colors ${
                  panel.sloppiness === s
                    ? "border-blue-400 bg-blue-500/20 text-blue-300"
                    : "border-transparent bg-neutral-700 text-gray-200 hover:bg-neutral-600"
                }`}
              >
                <svg viewBox="0 0 20 20" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round">
                  <path d={SLOPPINESS_ICON_PATHS[s]} />
                </svg>
              </button>
            ))}
          </div>
        </>
      )}

      {text && (
        <>
          <span className="text-xs text-gray-400">Font family</span>
          <div className="flex gap-1.5">
            {(Object.keys(FONT_FAMILIES) as FontFamily[]).map((f) => (
              <button
                key={f}
                title={FONT_FAMILIES[f].label}
                onClick={() => onFontFamilyChange(f)}
                className={`flex h-8 w-8 items-center justify-center rounded-md border transition-colors ${
                  text.fontFamily === f
                    ? "border-blue-400 bg-blue-500/20 text-blue-300"
                    : "border-transparent bg-neutral-700 text-gray-200 hover:bg-neutral-600"
                }`}
              >
                {FONT_FAMILY_ICONS[f]}
              </button>
            ))}
          </div>
          <span className="text-xs text-gray-400">Font size</span>
          <div className="flex gap-1.5">
            {(Object.keys(FONT_SIZES) as FontSizes[]).map((p) => (
              <button
                key={p}
                onClick={() => onFontSizeChange(FONT_SIZES[p])}
                className={`flex h-8 w-8 items-center justify-center rounded-md border text-sm font-medium transition-colors ${
                  text.fontSize === FONT_SIZES[p]
                    ? "border-blue-400 bg-blue-500/20 text-blue-300"
                    : "border-transparent bg-neutral-700 text-gray-200 hover:bg-neutral-600"
                }`}
              >
                {p}
              </button>
            ))}
          </div>
          <span className="text-xs text-gray-400">Text align</span>
          <div className="flex gap-1.5">
            {(["left", "center", "right"] as TextAlign[]).map((a) => (
              <button
                key={a}
                onClick={() => onTextAlignChange(a)}
                className={`flex h-8 w-8 items-center justify-center rounded-md border transition-colors ${
                  text.textAlign === a
                    ? "border-blue-400 bg-blue-500/20 text-blue-300"
                    : "border-transparent bg-neutral-700 text-gray-200 hover:bg-neutral-600"
                }`}
              >
                {TEXT_ALIGN_ICONS[a]}
              </button>
            ))}
          </div>
        </>
      )}
    </div>
    </>
  );
}
