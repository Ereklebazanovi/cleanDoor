"use client";

/**
 * Pick a building from a map, with a list beside it.
 *
 * The list is not a fallback, it is half the answer. Two entrances of the same
 * building sit about thirty metres apart, and at any zoom that shows a whole
 * district their pins overlap: a resident of "კორპ. B" would find their pin
 * buried under "კორპ. A" and simply could not finish registering. The list can
 * never overlap, so between them nothing is unreachable.
 *
 * They answer different questions, which is why both stay:
 *   the map  → "are you anywhere near me?"
 *   the list → "which one of these is exactly mine?"
 *
 * Selecting on one side moves the other: tap a pin and its row highlights, tap
 * a row and the camera flies to its pin and zooms in far enough to separate it
 * from its neighbour.
 *
 * It lives in a dialog because the registration card is 384px wide. Rather than
 * redesign a form that already works, the map borrows the whole screen for as
 * long as it is needed and hands it straight back.
 */
import { useRef, useState } from "react";
import { MapPin } from "lucide-react";
import { BuildingMap, type MapBuilding } from "@/components/map/BuildingMap";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

interface Props {
  buildings: MapBuilding[];
  /** Currently chosen building id, or "" for none. */
  value: string;
  onChange: (id: string) => void;
  disabled?: boolean;
}

export function BuildingPicker({ buildings, value, onChange, disabled }: Props) {
  const [open, setOpen] = useState(false);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger
        render={
          <Button
            type="button"
            variant="outline"
            className="h-10 w-full justify-start"
            disabled={disabled || buildings.length === 0}
          >
            <MapPin className="size-4" />
            რუკაზე არჩევა
          </Button>
        }
      />
      {/* `surface-app` is not a style choice here, it is a repair. The dialog
          renders through a portal onto `body`, which is OUTSIDE the wrapper
          that carries the light app palette, so without this it inherits the
          landing page's night tokens and opens as a black panel in the middle
          of a white form. */}
      <DialogContent className="surface-app max-w-[min(92vw,64rem)] sm:max-w-[min(92vw,64rem)]">
        {/* Mounted only while open, so the draft selection is simply born from
            `value` each time. Syncing it back with an effect would be the same
            thing written less safely. */}
        {open && (
          <PickerBody
            buildings={buildings}
            initial={value}
            onConfirm={(id) => {
              onChange(id);
              setOpen(false);
            }}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

function PickerBody({
  buildings,
  initial,
  onConfirm,
}: {
  buildings: MapBuilding[];
  initial: string;
  onConfirm: (id: string) => void;
}) {
  // Held locally so backing out of the dialog leaves the form untouched.
  const [draft, setDraft] = useState(initial);
  const [focus, setFocus] = useState<{ id: string; seq: number } | null>(
    initial ? { id: initial, seq: 0 } : null,
  );
  const seqRef = useRef(0);
  const rowRefs = useRef(new Map<string, HTMLButtonElement | null>());

  /** Tap on the map: mark it chosen and bring its row into view. */
  function pickFromMap(b: MapBuilding) {
    setDraft(b.id);
    rowRefs.current.get(b.id)?.scrollIntoView({ block: "nearest" });
  }

  /** Tap in the list: mark it chosen and fly the camera to it. */
  function pickFromList(id: string) {
    setDraft(id);
    seqRef.current += 1;
    setFocus({ id, seq: seqRef.current });
  }

  const chosen = buildings.find((b) => b.id === draft);

  return (
    <>
      <DialogHeader>
        <DialogTitle>აირჩიეთ თქვენი კორპუსი</DialogTitle>
        <DialogDescription>
          იპოვეთ რუკაზე ან აირჩიეთ სიიდან. ორივე ერთსა და იმავეს აჩვენებს.
        </DialogDescription>
      </DialogHeader>

      <div className="grid gap-4 md:grid-cols-[1.4fr_1fr]">
        <div className="h-80 md:h-104">
          <BuildingMap
            buildings={buildings}
            mode="select"
            theme="light"
            selectedId={draft || null}
            focus={focus}
            onSelect={pickFromMap}
          />
        </div>

        <div className="max-h-80 overflow-y-auto md:max-h-104">
          <ul className="grid gap-1.5">
            {buildings.map((b) => {
              const active = b.id === draft;
              return (
                <li key={b.id}>
                  <button
                    type="button"
                    ref={(el) => {
                      rowRefs.current.set(b.id, el);
                    }}
                    onClick={() => pickFromList(b.id)}
                    aria-pressed={active}
                    className={cn(
                      "w-full rounded-(--radius) border px-3 py-2.5 text-left transition-colors",
                      active
                        ? "border-foreground bg-muted"
                        : "border-border hover:bg-muted/60",
                    )}
                  >
                    <span className="block truncate text-sm font-medium">
                      {b.name}
                    </span>
                    <span className="block truncate text-xs text-muted-foreground">
                      {b.address}
                    </span>
                    <span className="mt-1 block text-xs text-muted-foreground">
                      {b.status === "live"
                        ? "სერვისი აქ მოქმედებს"
                        : b.count >= 2
                          ? `${b.count} მეზობელი ელოდება`
                          : "მოლოდინის რეჟიმი"}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      </div>

      <DialogFooter className="items-center gap-2 sm:justify-between">
        <p className="truncate text-sm text-muted-foreground">
          {chosen ? chosen.name : "ჯერ არაფერია არჩეული"}
        </p>
        <div className="flex gap-2">
          <DialogClose
            render={
              <Button type="button" variant="ghost">
                გაუქმება
              </Button>
            }
          />
          <Button type="button" disabled={!draft} onClick={() => onConfirm(draft)}>
            არჩევა
          </Button>
        </div>
      </DialogFooter>
    </>
  );
}
