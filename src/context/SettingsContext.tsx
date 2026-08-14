"use client";

/**
 * Runtime settings context.
 *
 * Publishes the three numbers the founders may change from `/admin/settings`
 * (see `@/lib/settings` for what is in scope and what deliberately is not).
 *
 * ⚠️ `useSettings()` ALWAYS returns a usable object. Before the document
 * arrives, and forever if it cannot be read, it returns the compiled-in
 * defaults, which are the values the app shipped with. That is what keeps this
 * from becoming a new way for the whole product to fail: no screen needs a
 * loading state for a threshold, and no screen needs to handle "no settings".
 */
import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import { DEFAULT_SETTINGS, type AppSettings } from "@/lib/settings";
import { subscribeSettings } from "@/lib/settingsStore";

interface SettingsContextValue {
  settings: AppSettings;
  /**
   * False until the stored document has been read at least once. Only the
   * admin panel needs this: it must not render an input pre-filled with a
   * default and let someone "save" it over a real stored value they never saw.
   * Every other screen can ignore it and use the numbers.
   */
  loaded: boolean;
}

const SettingsContext = createContext<SettingsContextValue>({
  settings: DEFAULT_SETTINGS,
  loaded: false,
});

export function SettingsProvider({ children }: { children: ReactNode }) {
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [loaded, setLoaded] = useState(false);

  useEffect(
    () =>
      subscribeSettings(
        (next) => {
          setSettings(next);
          setLoaded(true);
        },
        // A failed read is not worth surfacing anywhere: the defaults are the
        // values the app used to hard-code, so the product simply behaves as it
        // did before the panel existed.
        () => setLoaded(true),
      ),
    [],
  );

  return (
    <SettingsContext.Provider value={{ settings, loaded }}>
      {children}
    </SettingsContext.Provider>
  );
}

/** The live settings. Never null, never partial. */
export function useSettings(): AppSettings {
  return useContext(SettingsContext).settings;
}

/** Settings plus whether they have actually been read. For the admin panel. */
export function useSettingsState(): SettingsContextValue {
  return useContext(SettingsContext);
}
