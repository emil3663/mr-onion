/**
 * TFP-323 (D73 finding 3): a finished run or crawl job stayed in memory for as long as the server ran. Each kind keeps
 * its 20 most recently finished; older ones are dropped. A dropped run is read from its saved record (GET /api/run and
 * the history read it from disk); a crawl is read only by the page's poll, which stops at its result.
 */
export const KEPT_FINISHED_JOBS = 20;

/** Drops all but the `keep` most recently finished jobs. `finishedAt` is null for a job that isn't to be dropped yet. */
export function dropOldFinishedJobs<Job>(jobs: Map<string, Job>, finishedAt: (job: Job) => number | null, keep = KEPT_FINISHED_JOBS) {
    const finished = [...jobs]
        .map(([id, job]) => ({ id, at: finishedAt(job) }))
        .filter((entry): entry is { id: string; at: number } => entry.at !== null)
        .sort((a, b) => a.at - b.at);
    for (const { id } of finished.slice(0, Math.max(0, finished.length - keep))) jobs.delete(id);
}
