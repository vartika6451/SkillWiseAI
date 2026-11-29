import { useEffect, useState } from "react";
import { remainingFromSnapshot, type TimerSnapshot } from "./interviewEngineLogic";

export interface TimerReading {
  timer: TimerSnapshot;
  /** Browser time (ms) when the server reading arrived. */
  receivedAt: number;
}

/** Remaining interview seconds, ticking once per second while the server clock is running. */
export function useRemainingSeconds(reading: TimerReading | null): number | null {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!reading?.timer.running) return;
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [reading]);

  return reading ? remainingFromSnapshot(reading.timer, reading.receivedAt, now) : null;
}
