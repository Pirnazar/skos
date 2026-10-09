import { afterEach } from "vitest";

afterEach(() => {
  try {
    window.localStorage.clear();
  } catch {
    // jsdom без localStorage — ничего не делаем
  }
});
