"use client";

/**
 * Clean Door — the Tbilisi map.
 *
 * One component serves both places a map was promised:
 *
 *   mode="select"   registration. The resident finds their own building and
 *                   taps it, instead of hunting a dropdown.
 *   mode="density"  /admin/density. The same buildings, sized by how many
 *                   neighbours have signed up, so the admin can see at a glance
 *                   where a route is about to become profitable.
 *
 * ⚠️ Leaflet touches `window` and `document` the moment it is imported, so it
 * must never reach the server. Next 16 only allows `ssr: false` inside a Client
 * Component, and rather than depend on that, the library is pulled in with a
 * dynamic `import()` inside the effect. The module then simply never exists on
 * the server. The stylesheet is a static import because CSS is safe either way.
 *
 * Tiles are CARTO's grayscale basemaps, not Google. That is a design decision
 * before it is a cost one: Google's map is green, blue and yellow, and it would
 * be the only coloured thing on a monochrome brand. On a grey map our pins are
 * the only ink on the page.
 *
 * The work is split across three effects on purpose. Building the map, drawing
 * the pins and moving the camera change on completely different schedules, and
 * when they shared one effect every click rebuilt the whole map: the tiles
 * flashed white and the view jumped back to the start.
 */
import { useEffect, useRef, useState } from "react";
import type { Map as LeafletMap, Marker } from "leaflet";
import "leaflet/dist/leaflet.css";
import { useSettings } from "@/context/SettingsContext";
import { toneClass, type PinTone } from "@/lib/mapTone";

export interface MapBuilding {
  id: string;
  name: string;
  address: string;
  lat: number;
  lng: number;
  status: "forming" | "live";
  /** Everyone registered here, waiting and paying alike. */
  count: number;
  /**
   * Colour, on the dashboards. Absent on the customer-facing map, which stays
   * monochrome: a resident picks a building by name from the list beside it and
   * has no five states to tell apart, while an admin does.
   */
  tone?: PinTone;
}

/** Grayscale basemaps. `light` matches `.surface-app`, `dark` the landing. */
const TILES = {
  light: "https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png",
  dark: "https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png",
} as const;

const ATTRIBUTION =
  '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> &copy; <a href="https://carto.com/attributions">CARTO</a>';

/**
 * Smallest a pin may ever be. 44px is the accessibility floor for a touch
 * target; below it a pin on a phone is a thing you aim at and miss.
 */
const MIN_PIN = 44;

/**
 * Space kept around the outermost buildings when fitting the camera. A pin is
 * drawn centred on its point, so anything under half of `MIN_PIN` leaves the
 * edge ones sliced in half by the map's own border.
 */
const FIT_PADDING: [number, number] = [56, 56];

/**
 * The point being placed is drawn larger than any saved pin. It has to win a
 * crowded corner of the map at a glance: the admin is adding a building right
 * where the others already are.
 */
const DRAFT_PIN = 58;

import { TBILISI_CENTER } from "@/lib/geo";

interface Props {
  buildings: MapBuilding[];
  mode?: "select" | "density";
  theme?: "light" | "dark";
  /** Drawn with a ring. The user's current choice. */
  selectedId?: string | null;
  /**
   * Pans the camera to a building. Carries a sequence number so that asking for
   * the SAME building twice still re-centres: after panning away by hand, a
   * second tap on the same row has to bring you back, and a bare id would look
   * unchanged and do nothing.
   */
  focus?: { id: string; seq: number } | null;
  onSelect?: (building: MapBuilding) => void;
  /**
   * Turns the map into a coordinate picker: a click anywhere reports the point
   * under the cursor. Used by the admin when adding a building, instead of
   * typing two numbers into a box and hoping.
   */
  onPlace?: (point: { lat: number; lng: number }) => void;
  /** The point being placed, drawn distinctly from the saved buildings. */
  draft?: { lat: number; lng: number } | null;
  className?: string;
}

/**
 * Pin diameter in pixels.
 *
 * In `select` mode every building is one tap target of the same weight: the
 * resident is looking for their own address, and a neighbour's size is noise.
 *
 * In `density` mode the count is the message, so the pin grows with it, on a
 * SQUARE ROOT. The eye reads a circle by its area, not its width. Scale the
 * width straight off the count and a building with 12 homes draws 144 times
 * the area of one with 1, which is a picture that lies. Taking the root makes
 * the AREA proportional to the count, so three times the ink really is three
 * times the households.
 *
 * `MIN_PIN` softens that proportionality at the very bottom (a building with 0
 * would otherwise be a point), which is the honest trade: a floor you can tap
 * beats a mathematically pure dot nobody can hit.
 */
function pinSize(count: number, mode: "select" | "density"): number {
  if (mode === "select") return MIN_PIN;
  return Math.max(MIN_PIN, Math.round(34 + Math.sqrt(Math.max(count, 0)) * 8));
}

function pinHtml(
  b: MapBuilding,
  mode: "select" | "density",
  selected: boolean,
  /** The live density threshold, from `/admin/settings`. A plain function, so
   *  it cannot read the context itself; the component passes it down. */
  viable: number,
) {
  const size = pinSize(b.count, mode);
  const live = b.status === "live";

  // Three states, three weights of ink. A live building is solid, because it is
  // a fact; one still gathering neighbours is hollow, because it is a promise.
  // `ready` gets the heavy outline: it is the only state that asks the admin to
  // do something.
  //
  // The table below the map carries five states, and the two never contradict
  // because size already says what the missing rings would. A live building
  // running at a loss is exactly a live building with few homes, so it draws as
  // a small solid pin next to a large one. Giving it a fourth ring would encode
  // the same fact twice and make both harder to read.
  const state = b.tone
    ? toneClass(b.tone)
    : live
      ? "cd-pin--live"
      : b.count >= viable
        ? "cd-pin--ready"
        : "cd-pin--forming";

  // The admin needs to see every number, including a zero: an empty building is
  // exactly the thing being decided about.
  //
  // A resident being invited to sign up does not. "0 neighbours here" is a
  // reason to close the tab, and "1" is barely better, so below two the pin is
  // simply a circle. It still marks the building, it just stops arguing against
  // itself. (Founders' decision, 2026-08-02.)
  const label =
    mode === "density" ? String(b.count) : b.count >= 2 ? String(b.count) : "";

  return `<span
    class="cd-pin ${state}${selected ? " cd-pin--selected" : ""}"
    style="width:${size}px;height:${size}px"
  ><span class="cd-pin__num">${label}</span></span>`;
}

export function BuildingMap({
  buildings,
  mode = "select",
  theme = "light",
  selectedId = null,
  focus = null,
  onSelect,
  onPlace,
  draft = null,
  className,
}: Props) {
  const { viable } = useSettings();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<LeafletMap | null>(null);
  const leafletRef = useRef<typeof import("leaflet") | null>(null);
  const markersRef = useRef(new Map<string, Marker>());
  const draftRef = useRef<Marker | null>(null);
  /** Which set of buildings the camera was last fitted to. */
  const fittedRef = useRef<string>("");
  /** The points that fit produced, so a resize can repeat it. */
  const boundsRef = useRef<[number, number][] | null>(null);
  const [ready, setReady] = useState(false);
  /** Derived, not the callback itself, so a fresh arrow does not redraw pins. */
  const placing = !!onPlace;

  // `onSelect` is read from a ref so a caller passing an inline arrow does not
  // redraw every pin on every render. Assigned in an effect rather than during
  // render: a ref written mid-render is not safe under concurrent rendering.
  const onSelectRef = useRef(onSelect);
  const onPlaceRef = useRef(onPlace);
  useEffect(() => {
    onSelectRef.current = onSelect;
    onPlaceRef.current = onPlace;
  });

  // ── 1. Build the map. Only the basemap can force this to happen again. ──
  useEffect(() => {
    let cancelled = false;
    let resize: ResizeObserver | null = null;
    // Captured here so the cleanup below closes over this exact Map rather than
    // reading `markersRef.current` after it may already point somewhere else.
    const markers = markersRef.current;

    (async () => {
      const L = await import("leaflet");
      // Strict mode runs effects twice; the second run must not build a second
      // map on a container the first one already claimed.
      if (cancelled || !containerRef.current || mapRef.current) return;

      const map = L.map(containerRef.current, {
        zoomControl: true,
        // Off at construction, armed on first touch. See below.
        scrollWheelZoom: false,
        attributionControl: true,
      });

      /*
       * Wheel zoom, without stealing the page scroll.
       *
       * Leaving it on means a map halfway down a long page eats the wheel as
       * you scroll past, which is the single most hated map behaviour there is.
       * Leaving it off means +/- is the only way to zoom, which is what it felt
       * like in use: fiddly, and wrong on a trackpad.
       *
       * So the map arms itself the first time it is actually touched. Once you
       * have clicked into it, the wheel zooms for as long as the pointer stays
       * inside, and goes back to scrolling the page the moment it leaves. Both
       * behaviours end up where you would expect them.
       */
      const el = map.getContainer();
      let armed = false;
      el.addEventListener("pointerdown", () => {
        armed = true;
        map.scrollWheelZoom.enable();
      });
      el.addEventListener("pointerenter", () => {
        if (armed) map.scrollWheelZoom.enable();
      });
      el.addEventListener("pointerleave", () => {
        map.scrollWheelZoom.disable();
      });
      // A trackpad pinch arrives as a wheel event with ctrl held. That gesture
      // can never be confused with scrolling the page, so it arms the map on
      // its own rather than waiting to be clicked first.
      el.addEventListener(
        "wheel",
        (e) => {
          if (e.ctrlKey && !armed) {
            armed = true;
            map.scrollWheelZoom.enable();
          }
        },
        { passive: true },
      );

      // Leaflet prefixes the credit with its own name and a flag emoji. The
      // data credit is required and stays; the flag is not ours to fly.
      map.attributionControl.setPrefix(false);

      L.tileLayer(TILES[theme], {
        attribution: ATTRIBUTION,
        maxZoom: 19,
        detectRetina: true,
      }).addTo(map);

      map.setView(TBILISI_CENTER, 13);

      // Placing a point is a map-wide click, not a click on any one pin.
      map.on("click", (e) => {
        onPlaceRef.current?.({ lat: e.latlng.lat, lng: e.latlng.lng });
      });

      // ⚠️ Leaflet measures its container once, at construction. Inside a dialog
      // that is mid-animation the box is still being scaled, so the map records
      // the wrong size and the fitted view spills past the edges: the pins at
      // the boundary end up sliced in half by the map's own border. Watching the
      // box and re-measuring is the only reliable fix, and it also covers a
      // window resize and a phone being turned sideways.
      resize = new ResizeObserver(() => {
        map.invalidateSize({ animate: false });
        if (boundsRef.current?.length) {
          map.fitBounds(boundsRef.current, {
            padding: FIT_PADDING,
            maxZoom: 15,
            animate: false,
          });
        }
      });
      resize.observe(containerRef.current);

      leafletRef.current = L;
      mapRef.current = map;
      setReady(true);
    })();

    return () => {
      cancelled = true;
      resize?.disconnect();
      markers.clear();
      draftRef.current = null;
      fittedRef.current = "";
      boundsRef.current = null;
      mapRef.current?.remove();
      mapRef.current = null;
      leafletRef.current = null;
      setReady(false);
    };
  }, [theme]);

  // ── 2. Draw the pins. Cheap enough to redo wholesale at this scale. ──
  useEffect(() => {
    const L = leafletRef.current;
    const map = mapRef.current;
    if (!ready || !L || !map) return;

    for (const marker of markersRef.current.values()) marker.remove();
    markersRef.current.clear();

    for (const b of buildings) {
      const marker = L.marker([b.lat, b.lng], {
        icon: L.divIcon({
          html: pinHtml(b, mode, b.id === selectedId, viable),
          className: "cd-pin-wrap",
          iconSize: [0, 0],
        }),
        keyboard: true,
        title: b.name,
        alt: b.name,
        // While a point is being placed, the saved pins must not swallow the
        // click. New buildings are added exactly where the old ones already
        // are, so the admin's first tap lands on a neighbour more often than
        // not, and a tap that silently does nothing reads as a broken map.
        interactive: !placing,
      });

      marker.bindTooltip(`<strong>${b.name}</strong><br/>${b.address}`, {
        direction: "top",
        offset: [0, -18],
        className: "cd-tip",
      });
      marker.on("click", () => onSelectRef.current?.(b));
      marker.addTo(map);
      markersRef.current.set(b.id, marker);
    }

    // Fit the camera to the buildings, but only when the SET of buildings
    // changes. Refitting on every selection would yank the view out from under
    // someone who had just panned to read a street name.
    const signature = buildings.map((b) => b.id).join("|");
    if (buildings.length > 0 && signature !== fittedRef.current) {
      const points = buildings.map((b) => [b.lat, b.lng] as [number, number]);
      boundsRef.current = points;
      map.fitBounds(points, { padding: FIT_PADDING, maxZoom: 15 });
      fittedRef.current = signature;
    }
  }, [ready, buildings, mode, selectedId, placing, viable]);

  // ── 3. The point being placed, kept apart from the saved buildings. ──
  useEffect(() => {
    const L = leafletRef.current;
    const map = mapRef.current;
    if (!ready || !L || !map) return;

    draftRef.current?.remove();
    draftRef.current = null;
    if (!draft) return;

    draftRef.current = L.marker([draft.lat, draft.lng], {
      icon: L.divIcon({
        html: `<span class="cd-pin cd-pin--draft" style="width:${DRAFT_PIN}px;height:${DRAFT_PIN}px"></span>`,
        className: "cd-pin-wrap",
        iconSize: [0, 0],
      }),
      // Not clickable: a click on it has to fall through to the map, or the
      // admin could never nudge the pin by tapping the spot it already covers.
      interactive: false,
      // Leaflet stacks markers by latitude, so the point being placed can end
      // up UNDER a saved building. New buildings go next to old ones almost by
      // definition, so this is the normal case, not an edge one.
      zIndexOffset: 1000,
    }).addTo(map);
  }, [ready, draft]);

  // ── 4. Move the camera when the caller points at a building. ──
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map || !focus) return;

    const target = buildings.find((b) => b.id === focus.id);
    if (!target) return;

    // Zoom in far enough that neighbouring entrances separate. At the overview
    // zoom two buildings thirty metres apart sit on top of each other, which is
    // exactly the case this exists to rescue.
    map.flyTo([target.lat, target.lng], Math.max(map.getZoom(), 17), {
      duration: 0.6,
    });
    markersRef.current.get(focus.id)?.openTooltip();
  }, [ready, focus, buildings]);

  return (
    // `height: 100%` is not decoration. Leaflet measures its container on init,
    // and `.cd-map` is sized off this box, so without it the whole map collapses
    // to zero pixels: the tiles load, the pins mount, and nothing is on screen.
    <div className={className} style={{ position: "relative", height: "100%" }}>
      <div
        ref={containerRef}
        className={onPlace ? "cd-map cd-map--placing" : "cd-map"}
        role="application"
        aria-label="თბილისის რუკა კორპუსებით"
      />
      {!ready && (
        <div className="cd-map__loading font-plate">რუკა იტვირთება</div>
      )}
    </div>
  );
}
