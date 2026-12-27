import rough from "roughjs";
import type { Drawable, Options } from "roughjs/bin/core";

// A small diagram drawn with the same roughjs the canvas uses ("artist" sloppiness).
// Fixed seeds keep the server and client output identical (no hydration mismatch) and the wobble stable.
const gen = rough.generator();

const INK = "#e4e5ea";
const YELLOW = "#f5c451";
const GREEN = "#4cc38a";
const RED = "#f0716e";
const BLUE = "#6ea2f8";

const base = (seed: number, stroke: string, extra: Options = {}): Options => ({
  seed,
  stroke,
  strokeWidth: 2,
  roughness: 1.2,
  bowing: 1,
  ...extra,
});

// a roughjs line plus two short head strokes, like the app's arrow tool
function arrow(x1: number, y1: number, x2: number, y2: number, seed: number, stroke: string): Drawable[] {
  const angle = Math.atan2(y2 - y1, x2 - x1);
  const head = 14;
  const spread = Math.PI / 7;
  const o = base(seed, stroke);
  return [
    gen.line(x1, y1, x2, y2, o),
    gen.line(x2, y2, x2 - head * Math.cos(angle - spread), y2 - head * Math.sin(angle - spread), o),
    gen.line(x2, y2, x2 - head * Math.cos(angle + spread), y2 - head * Math.sin(angle + spread), o),
  ];
}

// each group draws in as one step, in this order
const steps: Drawable[][] = [
  [gen.rectangle(36, 70, 150, 78, base(11, INK))],
  arrow(194, 109, 262, 109, 12, INK),
  [gen.polygon([[340, 46], [418, 109], [340, 172], [262, 109]], base(13, YELLOW))],
  arrow(422, 109, 478, 109, 14, GREEN),
  [gen.ellipse(530, 109, 92, 64, base(15, GREEN, { fill: "rgba(76,195,138,0.6)", fillStyle: "hachure", hachureGap: 7 }))],
  arrow(340, 178, 340, 246, 16, RED),
  [gen.rectangle(262, 254, 156, 70, base(17, RED, { fill: "rgba(240,113,110,0.55)", fillStyle: "hachure", hachureGap: 8 }))],
  [gen.curve([[70, 300], [100, 270], [140, 318], [180, 282], [212, 300]], base(18, BLUE))],
];

const labels: { x: number; y: number; text: string; color: string; size?: number }[] = [
  { x: 111, y: 116, text: "rough idea", color: INK },
  { x: 340, y: 116, text: "ship it?", color: YELLOW },
  { x: 452, y: 98, text: "yes", color: GREEN, size: 15 },
  { x: 530, y: 116, text: "launch", color: GREEN },
  { x: 362, y: 216, text: "no", color: RED, size: 15 },
  { x: 340, y: 296, text: "sketch more", color: RED },
  { x: 141, y: 338, text: "or just doodle", color: BLUE, size: 15 },
];

const STEP_MS = 280;

export function HeroSketch() {
  let i = 0;
  return (
    <svg
      viewBox="0 0 600 370"
      className="h-auto w-full"
      role="img"
      aria-label="A hand-drawn flowchart: rough idea, then ship it?, yes leads to launch, no leads to sketch more"
    >
      {steps.map((group, s) =>
        group.map((d) =>
          gen.toPaths(d).map((p) => (
            <path
              key={i++}
              d={p.d}
              stroke={p.stroke}
              strokeWidth={p.strokeWidth}
              fill={p.fill ?? "none"}
              strokeLinecap="round"
              pathLength={1}
              className="sketch-stroke"
              style={{ animationDelay: `${300 + s * STEP_MS}ms` }}
            />
          ))
        )
      )}
      {labels.map((l) => (
        <text
          key={l.text}
          x={l.x}
          y={l.y}
          fill={l.color}
          textAnchor="middle"
          fontFamily="HandDrawn, cursive"
          fontSize={l.size ?? 20}
          // the drawing shrinks with the screen; bigger labels on phones keep them readable
          className={`sketch-label ${l.size ? "max-sm:text-[21px]" : "max-sm:text-[26px]"}`}
          style={{ animationDelay: `${300 + steps.length * STEP_MS}ms` }}
        >
          {l.text}
        </text>
      ))}
    </svg>
  );
}
