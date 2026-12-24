"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { replyOf } from "@/app/_lib/api-reply";
import type { CleanupAnswer, CountsFor } from "@/lib/run/evidence-cleanup";

/**
 * TFP-329 (items 46, 48 and 52): Site lookup's one answer about the clean-up, for the line under its search box and
 * its card, so the card uses the line's count and a page has at most one count under way. Asked for:
 * - "waiting" while only the line is shown: the server counts only while the first approval waits;
 * - "not on" once the card is shown, and only if the answer in hand isn't counted and the card would show numbers.
 * The clean-up on, or "Not now", answers its state alone. Closing the lookup (it unmounts) cancels the read under
 * way, so it doesn't keep one of the browser's six connections to the server; the server's own read carries on, and
 * the next count shares it. A write's answer (a clear, an approval) replaces the answer, and nothing is read again.
 */
export interface CleanupView {
    answer: CleanupAnswer | null;
    /** The last read failed: its reason, in the API's words or "Mr Onion didn't answer." */
    error: string;
    /** The read under way, by number (for useSlowStep), or null. */
    reading: number | null;
    /** "Try again", and a write whose answer didn't come. */
    readAgain: () => void;
    /** A write's answer: the new state, and its numbers if counted. */
    set: (answer: CleanupAnswer) => void;
}

/** What to ask for, or null when the answer in hand serves (or a failure waits for "Try again"). */
export function countsToAsk(answer: CleanupAnswer | null, error: string, cardShown: boolean): CountsFor | null {
    if (error) return null;
    if (answer === null) return cardShown ? "not on" : "waiting";
    const cardWantsNumbers = cardShown && !answer.counted && answer.state !== "on" && !answer.notNow;
    return cardWantsNumbers ? "not on" : null;
}

export function useCleanupAnswer(cardShown: boolean): CleanupView {
    const [answer, setAnswer] = useState<CleanupAnswer | null>(null);
    const [error, setError] = useState("");
    const [reading, setReading] = useState<number | null>(null);
    const going = useRef<{ ticket: number; controller: AbortController } | null>(null);
    const tickets = useRef(0);
    const cardShownNow = useRef(cardShown);
    useEffect(() => {
        cardShownNow.current = cardShown;
    });

    const forget = () => {
        going.current?.controller.abort();
        going.current = null;
        tickets.current += 1;
    };

    /** One read at a time: asked while one is under way, it waits for that one's answer, then asks again if it must. */
    const read = useCallback((countsFor: CountsFor) => {
        if (going.current) return;
        const ticket = ++tickets.current;
        const controller = new AbortController();
        going.current = { ticket, controller };
        setReading(ticket);
        const query = countsFor === "waiting" ? "?counts=waiting" : "";
        fetch(`/api/evidence-cleanup${query}`, { cache: "no-store", signal: controller.signal })
            .then(replyOf)
            .then(
                (reply) => {
                    if (ticket !== tickets.current) return;
                    // A 2xx whose body didn't come (cut off) is no answer: kept, it would be asked for again and again.
                    const empty = !reply.error && Object.keys(reply.data).length === 0;
                    setError(empty ? "Mr Onion didn't answer." : reply.error);
                    if (!reply.error && !empty) setAnswer(reply.data as unknown as CleanupAnswer);
                },
                () => {
                    if (ticket === tickets.current) setError("Mr Onion didn't answer.");
                },
            )
            .finally(() => {
                if (going.current?.ticket !== ticket) return;
                going.current = null;
                setReading(null);
            });
    }, []);

    const ask = countsToAsk(answer, error, cardShown);
    useEffect(() => {
        if (ask) read(ask);
    }, [ask, read, reading]);
    // Unmounted (the window closed, or the page left): the read under way is cancelled.
    useEffect(() => forget, []);

    const readAgain = useCallback(() => {
        forget();
        setReading(null);
        setError("");
        read(cardShownNow.current ? "not on" : "waiting");
    }, [read]);
    const set = useCallback((next: CleanupAnswer) => {
        // A read begun before the write would answer with numbers from before it.
        forget();
        setReading(null);
        setError("");
        setAnswer(next);
    }, []);

    return { answer, error, reading, readAgain, set };
}
