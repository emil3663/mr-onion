"use client";

import { useEffect, useState } from "react";
import { LONG, LONG_AFTER_MS, SHOW_AFTER_MS } from "@/app/_lib/evidence-words";

/** Item 59: how far a step under way has gone: under SHOW_AFTER_MS nothing is said, so quick steps don't flicker. */
export type Shown = "quiet" | "shown" | "long";

/**
 * `step` names one busy period, a new number for each click or read, and null when there is none. The timers set state
 * only when they fire, and a step's phase is read against its own number, so a new step starts quiet.
 */
export function useSlowStep(step: number | null): Shown {
    const [phase, setPhase] = useState<{ step: number | null; shown: Shown }>({ step: null, shown: "quiet" });
    useEffect(() => {
        if (step === null) return;
        const timers = [setTimeout(() => setPhase({ step, shown: "shown" }), SHOW_AFTER_MS), setTimeout(() => setPhase({ step, shown: "long" }), LONG_AFTER_MS)];
        return () => timers.forEach(clearTimeout);
    }, [step]);
    return step !== null && phase.step === step ? phase.shown : "quiet";
}

/**
 * A step's message for a status line, or null while it is quiet. Past 10 seconds LONG follows in a node of its own, so a
 * screen reader says the addition alone, not the message again (each message announced once). The status line must be
 * aria-atomic="false": role="status" is atomic by default, which reads the whole region again on any change.
 */
export function stepText(message: string, shown: Shown) {
    if (shown === "quiet") return null;
    return (
        <>
            {message}
            {shown === "long" ? <span> {LONG}</span> : null}
        </>
    );
}
