"use client";

import { createContext, useContext, useState, ViewTransition, type ReactNode } from "react";

const Sliding = createContext(false);
/** True inside a period that has just slid in: its columns don't also grow. */
export const useSliding = () => useContext(Sliding);

/** An earlier period comes in from the left, a later one from the right; same start cross-fades. */
export function Slide({ from, to, children }: { from: string; to: string; children: ReactNode }) {
  const [seen, setSeen] = useState({ from, to, cls: "none" });
  if (seen.from !== from || seen.to !== to) {
    setSeen({ from, to, cls: from < seen.from ? "slide-earlier" : from > seen.from ? "slide-later" : "slide-fade" });
  }
  return (
    <Sliding value={seen.cls !== "none"}>
      {/* `update` only runs when the content inside changes in a transition. */}
      <ViewTransition default="none" update={seen.cls}>
        <div>{children}</div>
      </ViewTransition>
    </Sliding>
  );
}
