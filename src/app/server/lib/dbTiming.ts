import { AsyncLocalStorage } from "node:async_hooks";
import type { MongoClient } from "mongodb";
import mongoose from "mongoose";

/*
 * Temporary diagnostics, off unless KC_TIMING_LOGS=1 (set it in Vercel's environment variables;
 * remove it to stop). Splits a request's time into steps and, for each step, how much of it was:
 *   - dbMs:      MongoDB commands, from sending to the reply (network + the database, including
 *                any throttling by Atlas)
 *   - checkoutMs: waiting for a pool connection, including opening a new one
 *   - connectMs:  of that, opening new connections (TCP, TLS and sign-in)
 * plus the pool's state, whether this server instance had handled a request before, and the commands
 * it has sent outside requests (Mongoose creating indexes at start-up, for example).
 * cpuMs is the whole process's CPU, so it includes other requests running at the same time.
 *
 * To remove for good: delete this file, the monitorCommands and watchDbClient lines in
 * server/db/connect.ts, and the timer calls in api/messages/unread-count.
 */
export const DB_TIMING = process.env.KC_TIMING_LOGS === "1";

type DbTotals = { commands: number; dbMs: number; checkoutMs: number; newConnections: number; connectMs: number; slowest: string; slowestMs: number };
const zero = (): DbTotals => ({ commands: 0, dbMs: 0, checkoutMs: 0, newConnections: 0, connectMs: 0, slowest: "", slowestMs: 0 });

const requestTotals = new AsyncLocalStorage<DbTotals>();

// Commands sent outside any timed request (such as Mongoose creating indexes at start-up), by name
const background: Record<string, number> = {};

// One per server instance (shared by every route), so the first request can be told apart
const instance = ((globalThis as { __kcInstance?: { startedAt: number; requests: number } }).__kcInstance ??= {
  startedAt: Date.now(),
  requests: 0,
});

let watched: MongoClient | null = null;

type PoolLike = { totalConnectionCount: number; currentCheckedOutCount: number; pendingConnectionCount: number; waitQueueSize: number };

/** The connection pool's own counters (read from the driver; empty if its internals change). */
function poolState() {
  const out = { open: 0, inUse: 0, opening: 0, waiting: 0 };
  const servers = (watched as unknown as { topology?: { s?: { servers?: Map<string, { pool?: PoolLike }> } } })?.topology?.s?.servers;
  for (const server of servers?.values() ?? []) {
    const p = server.pool;
    if (!p) continue;
    out.open += p.totalConnectionCount ?? 0;
    out.inUse += p.currentCheckedOutCount ?? 0;
    out.opening += p.pendingConnectionCount ?? 0;
    out.waiting += p.waitQueueSize ?? 0;
  }
  return out;
}

/** Starts counting pool and command events for this client (once; only when timing is on). */
export function watchDbClient(client: MongoClient) {
  if (!DB_TIMING || watched === client) return;
  watched = client;
  client.on("connectionCheckOutFailed", (e) => {
    const t = requestTotals.getStore();
    if (t) t.checkoutMs += e.durationMS ?? 0;
  });
  client.on("connectionCheckedOut", (e) => {
    const t = requestTotals.getStore();
    if (t) t.checkoutMs += e.durationMS ?? 0;
  });
  client.on("connectionReady", (e) => {
    const t = requestTotals.getStore();
    if (t) {
      t.newConnections++;
      t.connectMs += e.durationMS ?? 0;
    }
  });
  const command = (e: { commandName: string; duration: number }) => {
    const t = requestTotals.getStore();
    if (!t) {
      background[e.commandName] = (background[e.commandName] || 0) + 1;
      return;
    }
    t.commands++;
    t.dbMs += e.duration;
    if (e.duration >= t.slowestMs) {
      t.slowestMs = e.duration;
      t.slowest = `${e.commandName} ${Math.round(e.duration)}ms`;
    }
  };
  client.on("commandSucceeded", command);
  client.on("commandFailed", command);
}

const round = (t: DbTotals) => ({
  commands: t.commands,
  dbMs: Math.round(t.dbMs),
  checkoutMs: Math.round(t.checkoutMs),
  newConnections: t.newConnections,
  connectMs: Math.round(t.connectMs),
  ...(t.slowest ? { slowest: t.slowest } : {}),
});

/**
 * Times one request in named steps. `run` wraps the handler so its MongoDB commands are
 * counted; `mark(name)` closes a step; `log(label, extra)` prints one JSON line.
 * Does nothing when timing is off.
 */
export function requestTimer() {
  const steps: Record<string, Record<string, unknown>> = {};
  const totals = zero();
  let last = { ...totals };
  let wall = performance.now();
  let cpu = process.cpuUsage();
  const started = performance.now();
  const requestNumber = ++instance.requests;
  const connectionOpenAtStart = mongoose.connection.readyState === 1;
  const poolAtStart = poolState();

  return {
    run<T>(fn: () => Promise<T>): Promise<T> {
      return DB_TIMING ? requestTotals.run(totals, fn) : fn();
    },
    mark(name: string) {
      if (!DB_TIMING) return;
      const usedCpu = process.cpuUsage(cpu);
      const delta = {
        ...totals,
        commands: totals.commands - last.commands,
        dbMs: totals.dbMs - last.dbMs,
        checkoutMs: totals.checkoutMs - last.checkoutMs,
        newConnections: totals.newConnections - last.newConnections,
        connectMs: totals.connectMs - last.connectMs,
        slowest: totals.slowest !== last.slowest ? totals.slowest : "",
      };
      steps[name] = {
        ms: Math.round(performance.now() - wall),
        cpuMs: Math.round((usedCpu.user + usedCpu.system) / 1000),
        ...(delta.commands || delta.checkoutMs ? round(delta) : {}),
        // 1 = connected; anything else means queries were held in Mongoose's buffer
        ...(mongoose.connection.readyState !== 1 ? { readyState: mongoose.connection.readyState } : {}),
      };
      last = { ...totals };
      wall = performance.now();
      cpu = process.cpuUsage();
    },
    log(label: string, extra: Record<string, unknown> = {}) {
      if (!DB_TIMING) return;
      console.log(
        `[${label} timing]`,
        JSON.stringify({
          ...extra,
          // true only for the first request this server instance has handled (any route timed here)
          coldStart: requestNumber === 1,
          instance: { requestNumber, ageMs: Date.now() - instance.startedAt, backgroundCommands: { ...background } },
          connectionOpenAtStart,
          pool: { atStart: poolAtStart, atEnd: poolState() },
          total: { ms: Math.round(performance.now() - started), db: round(totals) },
          steps,
        })
      );
    },
  };
}
