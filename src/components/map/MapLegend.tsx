/**
 * What the circles mean.
 *
 * The map shipped without one and the first question asked of it was what the
 * black and white circles meant. Fair: a shape without a key is a code. The
 * answer was to stop coding, colour the dashboard pins by state (see
 * `lib/mapTone.ts`) and then still say what each colour is.
 *
 * Labels come from the same file the pins read, so the two cannot drift.
 */
import {
  TONE_HINT,
  TONE_LABEL,
  TONE_ORDER,
  toneClass,
  type PinTone,
} from "@/lib/mapTone";

interface Props {
  /** Which states this particular map can actually show. */
  tones?: PinTone[];
  /** Adds the "being placed right now" marker. */
  withDraft?: boolean;
}

export function MapLegend({ tones = TONE_ORDER, withDraft = false }: Props) {
  return (
    <ul className="flex flex-wrap gap-x-5 gap-y-2 text-xs text-muted-foreground">
      {tones.map((tone) => (
        <li key={tone} className="flex items-center gap-2" title={TONE_HINT[tone]}>
          <span
            className={`cd-legend-dot ${toneClass(tone)}`}
            aria-hidden="true"
          />
          {TONE_LABEL[tone]}
        </li>
      ))}
      {withDraft && (
        <li
          className="flex items-center gap-2"
          title="ის წერტილი, რომელსაც ახლა ნიშნავთ"
        >
          <span className="cd-legend-dot cd-pin--draft" aria-hidden="true" />
          ახალი, ჯერ შეუნახავი
        </li>
      )}
    </ul>
  );
}
