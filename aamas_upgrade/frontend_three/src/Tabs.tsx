import type { ReactNode } from "react";

export interface TabDef {
  id: string;
  label: string;
  node: ReactNode;
}

/** Tab buttons over panels. Every panel stays mounted (hidden when not shown), so a slow request in one tab keeps running
 *  and its answer is there when the visitor comes back. */
export default function Tabs({ tabs, active, onChange }: { tabs: TabDef[]; active: string; onChange: (id: string) => void }) {
  return (
    <div>
      <div className="tabs" role="tablist">
        {tabs.map((t) => (
          <button key={t.id} type="button" role="tab" aria-selected={t.id === active} className={t.id === active ? "tab on" : "tab"} onClick={() => onChange(t.id)}>
            {t.label}
          </button>
        ))}
      </div>
      {tabs.map((t) => (
        <div key={t.id} role="tabpanel" aria-label={t.label} hidden={t.id !== active}>
          {t.node}
        </div>
      ))}
    </div>
  );
}
