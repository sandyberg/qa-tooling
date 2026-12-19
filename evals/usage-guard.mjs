// Plan-usage guard for eval runners. Every headless `claude -p --output-format stream-json` transcript carries a
// rate_limit_event with the plan's 5-hour and 7-day utilization. Feed each finished run's events to note(); call
// allow() before starting the next run: false once the 7-day window passes maxWeekly (or a run ended on a usage
// limit); it waits for the reset when the 5-hour window passes maxSession.
export function usageGuard({ maxWeekly = 0.6, maxSession = 0.9 } = {}) {
  let usage = null, stopped = null;
  return {
    note(events) {
      const rl = events.filter((e) => e.type === "rate_limit_event").pop()?.rate_limit_info;
      if (rl?.unifiedWindows) usage = { at: Date.now(), ...rl.unifiedWindows };
      const res = events.find((e) => e.type === "result");
      if (res?.is_error && /limit/i.test(String(res.result))) stopped = `run ended on a usage limit: ${String(res.result).slice(0, 200)}`;
    },
    async allow() {
      while (!stopped && usage) {
        const w = usage.seven_day, f = usage.five_hour;
        if (w && w.utilization >= maxWeekly) { stopped = `7-day usage at ${Math.round(w.utilization * 100)}% (limit ${maxWeekly * 100}%)`; break; }
        if (!(f && f.utilization >= maxSession)) break;
        const wait = Math.max(60e3, f.resetsAt * 1000 - Date.now() + 60e3);
        console.log(`# 5-hour usage at ${Math.round(f.utilization * 100)}%: waiting ${Math.round(wait / 60e3)} min for the reset`);
        await new Promise((r) => setTimeout(r, wait));
        usage = null;
      }
      return !stopped;
    },
    get usage() { return usage; },
    get stopped() { return stopped; },
    summary() {
      return (stopped ? `Stopped early: ${stopped}\n` : "") + (usage ? `Usage at the last run: 5-hour ${Math.round((usage.five_hour?.utilization ?? 0) * 100)}%, 7-day ${Math.round((usage.seven_day?.utilization ?? 0) * 100)}%` : "");
    },
  };
}
