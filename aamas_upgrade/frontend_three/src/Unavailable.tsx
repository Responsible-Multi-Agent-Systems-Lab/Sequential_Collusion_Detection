import { friendlyError } from "./logic";
import type { Load } from "./useLoad";

export type Wanted = "tour" | "agent" | "armsrace" | "defection";

export const WANTED_LABEL: Record<Wanted, string> = {
  tour: "The guided tour",
  agent: "The cartel-learns scene",
  armsrace: "The arms race",
  defection: "Cartel members decide",
};

const HOW: Record<Wanted, string> = {
  tour: "The tour is read from demo/backend/tour.json. If the backend is running and this still fails, regenerate it with: python scripts/tools/make_demo_tour.py",
  agent: "The scene is read from demo/backend/agent_policy.json. If the backend is running and this still fails, regenerate it with: python scripts/tools/train_cartel_agent.py",
  armsrace: "This scene replays a recorded run. Create the recording with: python aamas_upgrade/run_arms_race.py --rounds 6 --pulls 250 --heldout 60 (about 13 minutes)",
  defection: "This scene replays a recorded study. Create the recording with: python aamas_upgrade/run_defection.py (about 11 minutes)",
};

/** Shown instead of a silently dead button: says what is missing, how to get it, and lets the visitor retry. */
export default function Unavailable({ what, load, onRetry }: { what: Wanted; load: Load<unknown>; onRetry: () => void }) {
  const name = WANTED_LABEL[what];
  if (load.status === "loading") return <p>{name} is still loading from the backend...</p>;
  if (load.status === "ready") return <p>{name} is ready; opening it...</p>;
  return (
    <div>
      <p>{`${name} could not be loaded.`}</p>
      <p className="error">{friendlyError(load.error)}</p>
      <p className="notice">{HOW[what]}</p>
      <button type="button" className="btn primary" onClick={onRetry}>
        Retry
      </button>
    </div>
  );
}
