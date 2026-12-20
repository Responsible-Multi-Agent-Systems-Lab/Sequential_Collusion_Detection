import { afterEach, describe, expect, it, vi } from "vitest";

import { AUTO_OPEN_KEY, readAutoOpen, writeAutoOpen } from "./prefs";

afterEach(() => {
  localStorage.clear();
  vi.restoreAllMocks();
});

describe("auto-open preference", () => {
  it("is on until the viewer turns it off, and remembers the choice", () => {
    expect(readAutoOpen()).toBe(true);
    writeAutoOpen(false);
    expect(localStorage.getItem(AUTO_OPEN_KEY)).toBe("0");
    expect(readAutoOpen()).toBe(false);
    writeAutoOpen(true);
    expect(readAutoOpen()).toBe(true);
  });

  it("falls back to on when storage cannot be read, and does not throw when it cannot be written", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    expect(readAutoOpen()).toBe(true);
    expect(() => writeAutoOpen(false)).not.toThrow();
  });
});
