"use client";

import { useEffect, useState } from "react";
import {
  isCurrentBoard,
  unpack,
  type Board,
  type BoardVersion,
  type Directory,
  type Period,
} from "@/lib/board";
import { readLive, whileVisible } from "@/lib/publication";

const storageKey = (period: Period) => "flop.directory.v2." + period;
const pending = new Map<Period, Promise<Board>>();
const memory = new Map<Period, Board>();

function cached(period: Period) {
  if (memory.has(period)) return memory.get(period);
  try {
    const saved = localStorage.getItem(storageKey(period));
    if (saved) memory.set(period, unpack(JSON.parse(saved)));
  } catch {
    // Browsers with disabled storage still share the in-memory directory.
  }
  return memory.get(period);
}

async function download(period: Period, live: boolean) {
  const path = live
    ? "/api/live/" + period
    : period === "all"
      ? "/api/board"
      : "/api/board/" + period;
  const payload = await readLive<Directory>(path);
  const board = unpack(payload);
  const previous = memory.get(period);
  if (previous && previous.through > board.through) return previous;
  memory.set(period, board);
  try {
    localStorage.setItem(storageKey(period), JSON.stringify(payload));
  } catch {
    // Storage quota is optional.
  }
  return board;
}

async function load(period: Period, version: BoardVersion) {
  const saved = cached(period);
  if (saved && isCurrentBoard(saved, version)) return saved;
  // A stale local directory means we already know a different scan is
  // published. Otherwise prefer the static directory on first load.
  for (const live of saved ? [true] : [false, true]) {
    let request = pending.get(period);
    if (!request) {
      request = download(period, live).finally(() => pending.delete(period));
      pending.set(period, request);
    }
    const board = await request;
    if (isCurrentBoard(board, version)) return board;
  }
  throw new Error("Directory still updating");
}

export function useDirectory(period: Period, initial: Board, needed: boolean) {
  const [loaded, setLoaded] = useState<Partial<Record<Period, Board>>>({});
  const [failed, setFailed] = useState<string>();
  const [attempt, setAttempt] = useState(0);
  const { through, total, posts } = initial;
  const saved = loaded[period];
  const current = saved && isCurrentBoard(saved, initial) ? saved : initial;
  const complete = current.rows.length === current.total;
  // Keep the previous table, counts and timestamp together until the new
  // directory is ready. This also preserves scroll on filtered pages.
  const refreshing = needed && !complete && !!saved;
  const data = refreshing ? saved : current;
  const key = period + ":" + through;
  useEffect(() => {
    if (!needed || complete) return;
    return whileVisible(async (visible) => {
      try {
        const board = await load(period, { through, total, posts });
        if (visible()) setLoaded((previous) => ({ ...previous, [period]: board }));
      } catch (error) {
        if (visible() && !refreshing) setFailed(key);
        throw error;
      }
    });
  }, [period, needed, complete, refreshing, through, total, posts, attempt, key]);
  return {
    data,
    directory: complete || refreshing ? data.rows : failed === key ? null : undefined,
    retry() {
      setFailed(undefined);
      setAttempt((v) => v + 1);
    },
  };
}
