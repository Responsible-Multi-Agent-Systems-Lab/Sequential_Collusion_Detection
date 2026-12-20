import { useCallback, useEffect, useState } from "react";

export type Load<T> = { status: "loading" } | { status: "ready"; value: T } | { status: "failed"; error: string };

export const valueOf = <T,>(l: Load<T>): T | null => (l.status === "ready" ? l.value : null);

/** Load something from the backend once, keep its status, and allow a retry. */
export function useLoad<T>(fetcher: () => Promise<T>): [Load<T>, () => void] {
  const [state, setState] = useState<Load<T>>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    setState({ status: "loading" });
    fetcher()
      .then((value) => live && setState({ status: "ready", value }))
      .catch((e: Error) => live && setState({ status: "failed", error: e.message }));
    return () => {
      live = false;
    };
    // the fetchers are module-level functions: only a retry should reload
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attempt]);
  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  return [state, retry];
}
