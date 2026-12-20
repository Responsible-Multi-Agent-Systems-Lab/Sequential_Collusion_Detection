import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import ErrorBoundary from "./ErrorBoundary";

function Boom(): never {
  throw new Error("kaboom");
}

afterEach(() => vi.restoreAllMocks());

describe("ErrorBoundary", () => {
  it("renders its children when nothing goes wrong", () => {
    render(<ErrorBoundary><p>all well</p></ErrorBoundary>);
    expect(screen.getByText("all well")).toBeInTheDocument();
  });

  it("shows what went wrong and a reload button instead of a blank screen", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const reload = vi.fn();
    vi.stubGlobal("location", { ...window.location, reload });
    render(<ErrorBoundary><Boom /></ErrorBoundary>);
    expect(screen.getByRole("alert")).toHaveTextContent("The desk jammed.");
    expect(screen.getByRole("alert")).toHaveTextContent("kaboom");
    fireEvent.click(screen.getByRole("button", { name: "Reload the desk" }));
    expect(reload).toHaveBeenCalled();
    vi.unstubAllGlobals();
  });
});
