"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";

const STORAGE_KEY = "clausen_theme_mode";

const ThemeContext = createContext({
  mode: "system",
  resolvedTheme: "light",
  setMode: () => {},
  toggleTheme: () => {},
});

function resolveMode(mode) {
  if (mode === "light" || mode === "dark") return mode;
  if (typeof window !== "undefined" && window.matchMedia) {
    return window.matchMedia("(prefers-color-scheme: dark)").matches
      ? "dark"
      : "light";
  }
  return "light";
}

function applyThemeAttr(resolved) {
  if (typeof document !== "undefined") {
    document.documentElement.setAttribute("data-theme", resolved);
    document.documentElement.style.colorScheme = resolved;
  }
}

export function ThemeProvider({ children, defaultMode = "system" }) {
  const [mode, setModeState] = useState(defaultMode);
  const [resolvedTheme, setResolvedTheme] = useState("light");

  useEffect(() => {
    const id = window.setTimeout(() => {
      const saved = window.localStorage.getItem(STORAGE_KEY);
      const initialMode =
        saved === "light" || saved === "dark" || saved === "system"
          ? saved
          : defaultMode;
      const initialResolved = resolveMode(initialMode);
      setModeState(initialMode);
      setResolvedTheme(initialResolved);
      applyThemeAttr(initialResolved);
    }, 0);
    return () => window.clearTimeout(id);
  }, [defaultMode]);

  useEffect(() => {
    if (mode !== "system" || typeof window === "undefined" || !window.matchMedia) {
      return undefined;
    }
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = (e) => {
      const next = e.matches ? "dark" : "light";
      setResolvedTheme(next);
      applyThemeAttr(next);
    };
    if (mq.addEventListener) mq.addEventListener("change", onChange);
    else if (mq.addListener) mq.addListener(onChange);
    return () => {
      if (mq.removeEventListener) mq.removeEventListener("change", onChange);
      else if (mq.removeListener) mq.removeListener(onChange);
    };
  }, [mode]);

  const setMode = useCallback((nextMode) => {
    const valid =
      nextMode === "light" || nextMode === "dark" || nextMode === "system"
        ? nextMode
        : "system";
    setModeState(valid);
    if (typeof window !== "undefined") {
      window.localStorage.setItem(STORAGE_KEY, valid);
    }
    const resolved = resolveMode(valid);
    setResolvedTheme(resolved);
    applyThemeAttr(resolved);
  }, []);

  const toggleTheme = useCallback(() => {
    setMode(resolvedTheme === "dark" ? "light" : "dark");
  }, [resolvedTheme, setMode]);

  const value = useMemo(
    () => ({
      mode,
      theme: resolvedTheme,
      resolvedTheme,
      setMode,
      setTheme: setMode,
      toggleTheme,
    }),
    [mode, resolvedTheme, setMode, toggleTheme]
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme() {
  return useContext(ThemeContext);
}
