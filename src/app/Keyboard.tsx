import { midiName, pitchClassOf } from "../music/notes.ts";
import type { HandPart } from "../exercise/layout.ts";

const BLACK = new Set([1, 3, 6, 8, 10]);
const WHITE_W = 14;
const WHITE_H = 64;
const BLACK_W = 9;
const BLACK_H = 40;

interface Props {
  parts: HandPart[];
  tonic: number;
  /** Pitches sounding right now, e.g. from MIDI input. */
  active?: ReadonlySet<number>;
}

/** A strip of keyboard covering the exercise, with each hand's notes marked. */
export function Keyboard({ parts, tonic, active }: Props) {
  const all = parts.flatMap((p) => p.pitches);
  // Pad to whole white keys either side.
  let low = Math.min(...all) - 2;
  let high = Math.max(...all) + 2;
  while (BLACK.has(pitchClassOf(low))) low--;
  while (BLACK.has(pitchClassOf(high))) high++;

  const hands = new Map<number, Set<HandPart["hand"]>>();
  for (const part of parts) {
    for (const p of part.pitches) {
      if (!hands.has(p)) hands.set(p, new Set());
      hands.get(p)!.add(part.hand);
    }
  }

  const whites: number[] = [];
  const blacks: { pitch: number; x: number }[] = [];
  for (let p = low; p <= high; p++) {
    if (BLACK.has(pitchClassOf(p)))
      blacks.push({ pitch: p, x: whites.length * WHITE_W - BLACK_W / 2 });
    else whites.push(p);
  }

  const cls = (p: number, black: boolean) => {
    const h = hands.get(p);
    return [
      "key",
      black ? "black" : "white",
      h?.has("left") && "lh",
      h?.has("right") && "rh",
      h && pitchClassOf(p) === tonic && "tonic",
      active?.has(p) && "active",
    ]
      .filter(Boolean)
      .join(" ");
  };

  const width = whites.length * WHITE_W;
  return (
    <svg
      class="keyboard"
      viewBox={`0 0 ${width} ${WHITE_H}`}
      role="img"
      aria-label={`Keyboard from ${midiName(low)} to ${midiName(high)} showing the notes to play`}
    >
      {whites.map((p, i) => (
        <rect
          key={p}
          class={cls(p, false)}
          x={i * WHITE_W}
          y={0}
          width={WHITE_W}
          height={WHITE_H}
          rx={2}
        >
          <title>{midiName(p)}</title>
        </rect>
      ))}
      {blacks.map(({ pitch, x }) => (
        <rect
          key={pitch}
          class={cls(pitch, true)}
          x={x}
          y={0}
          width={BLACK_W}
          height={BLACK_H}
          rx={1.5}
        >
          <title>{midiName(pitch)}</title>
        </rect>
      ))}
      {whites.map(
        (p, i) =>
          pitchClassOf(p) === 0 && (
            <text key={`c${p}`} class="key-label" x={i * WHITE_W + WHITE_W / 2} y={WHITE_H - 5}>
              {midiName(p)}
            </text>
          ),
      )}
    </svg>
  );
}
