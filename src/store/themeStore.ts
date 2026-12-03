import { create } from "zustand";

export type ThemeChoice = "dark" | "light" | "system";
export type Theme = "dark" | "light";

const KEY = "fuel-station-theme";

function readChoice(): ThemeChoice {
  try {
    const v = localStorage.getItem(KEY);
    return v === "light" || v === "dark" || v === "system" ? v : "dark";
  } catch {
    return "dark";
  }
}

const systemTheme = (): Theme =>
  typeof window !== "undefined" && window.matchMedia?.("(prefers-color-scheme: light)").matches ? "light" : "dark";

const resolve = (choice: ThemeChoice): Theme => (choice === "system" ? systemTheme() : choice);

function apply(theme: Theme) {
  document.documentElement.dataset.theme = theme;
  // Phone status bar colour follows the theme
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", theme === "light" ? "#F3F5F4" : "#0E1116");
}

interface ThemeState {
  /** What the user picked */
  choice: ThemeChoice;
  /** What is showing now */
  theme: Theme;
  setChoice: (choice: ThemeChoice) => void;
  toggle: () => void;
}

export const useThemeStore = create<ThemeState>((set, get) => ({
  choice: readChoice(),
  theme: resolve(readChoice()),
  setChoice: (choice) => {
    try {
      localStorage.setItem(KEY, choice);
    } catch {
      /* private mode: the choice lasts until the tab closes */
    }
    const theme = resolve(choice);
    apply(theme);
    set({ choice, theme });
  },
  toggle: () => get().setChoice(get().theme === "dark" ? "light" : "dark"),
}));

/** Applies the saved theme and follows the device setting when "system" is chosen. */
export function startTheme() {
  apply(useThemeStore.getState().theme);
  window.matchMedia?.("(prefers-color-scheme: light)").addEventListener?.("change", () => {
    const { choice } = useThemeStore.getState();
    if (choice !== "system") return;
    const theme = systemTheme();
    apply(theme);
    useThemeStore.setState({ theme });
  });
}
