"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useSyncExternalStore } from "react";

const STORAGE_KEY = "clausen_layout_preferences";
const EVENT_NAME = "clausen-preferences-change";

const DEFAULTS = {
  contentLayout: "full-width",
  navbarStyle: "sticky",
  sidebarVariant: "inset",
  sidebarCollapsible: "icon",
};

const DEFAULT_JSON = JSON.stringify(DEFAULTS);

function subscribe(callback) {
  if (typeof window === "undefined") return () => {};
  window.addEventListener("storage", callback);
  window.addEventListener(EVENT_NAME, callback);
  return () => {
    window.removeEventListener("storage", callback);
    window.removeEventListener(EVENT_NAME, callback);
  };
}

function getSnapshot() {
  if (typeof window === "undefined") return DEFAULT_JSON;
  try {
    return window.localStorage.getItem(STORAGE_KEY) || DEFAULT_JSON;
  } catch {
    return DEFAULT_JSON;
  }
}

function getServerSnapshot() {
  return DEFAULT_JSON;
}

const PreferencesContext = createContext({
  ...DEFAULTS,
  setPreference: () => {},
  resetPreferences: () => {},
});

export function PreferencesProvider({ children }) {
  const raw = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);

  const prefs = useMemo(() => {
    try {
      const parsed = JSON.parse(raw);
      return {
        contentLayout: parsed.contentLayout || DEFAULTS.contentLayout,
        navbarStyle: parsed.navbarStyle || DEFAULTS.navbarStyle,
        sidebarVariant: parsed.sidebarVariant || DEFAULTS.sidebarVariant,
        sidebarCollapsible: parsed.sidebarCollapsible || DEFAULTS.sidebarCollapsible,
      };
    } catch {
      return DEFAULTS;
    }
  }, [raw]);

  useEffect(() => {
    if (typeof document === "undefined") return;
    document.documentElement.dataset.contentLayout = prefs.contentLayout;
    document.documentElement.dataset.navbarStyle = prefs.navbarStyle;
  }, [prefs.contentLayout, prefs.navbarStyle]);

  const setPreference = useCallback(
    (key, value) => {
      try {
        const current = JSON.parse(window.localStorage.getItem(STORAGE_KEY) || DEFAULT_JSON);
        const next = { ...DEFAULTS, ...current, [key]: value };
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
        window.dispatchEvent(new Event(EVENT_NAME));
      } catch {}
    },
    []
  );

  const resetPreferences = useCallback(() => {
    try {
      window.localStorage.removeItem(STORAGE_KEY);
      window.dispatchEvent(new Event(EVENT_NAME));
    } catch {}
  }, []);

  const value = useMemo(
    () => ({ ...prefs, setPreference, resetPreferences }),
    [prefs, setPreference, resetPreferences]
  );

  return (
    <PreferencesContext.Provider value={value}>
      {children}
    </PreferencesContext.Provider>
  );
}

export function usePreferences() {
  return useContext(PreferencesContext);
}
