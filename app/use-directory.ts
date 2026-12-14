"use client";

import { useEffect, useState } from "react";
import { isCurrentBoard, unpack, type Board, type BoardVersion, type Period } from "@/lib/board";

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

async function download(period: Period) {
  const path = period === "all" ? "/api/board" : "/api/board/" + period;
  const res = await fetch(path, { signal: AbortSignal.timeout(12000) });
  if (!res.ok) throw new Error("Directory unavailable");
  const payload = await res.json();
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
  for (let attempt = 0; attempt < 2; attempt++) {
    // Concurrent search, pin and pagination share one request. ISR may
    // return the previous scan once while it regenerates the directory.
    if (attempt) await new Promise((resolve) => setTimeout(resolve, 3000));
    let request = pending.get(period);
    if (!request) {
      request = download(period).finally(() => pending.delete(period));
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
  const data = saved && isCurrentBoard(saved, initial) ? saved : initial;
  const key = period + ":" + through;
  const complete = data.rows.length === data.total;
  useEffect(() => {
    if (!needed || complete) return;
    let active = true;
    load(period, { through, total, posts }).then(
      (board) => {
        if (active) setLoaded((previous) => ({ ...previous, [period]: board }));
      },
      () => {
        if (active) setFailed(key);
      },
    );
    return () => {
      active = false;
    };
  }, [period, needed, complete, through, total, posts, attempt, key]);
  return {
    data,
    directory: complete ? data.rows : failed === key ? null : undefined,
    retry() {
      setFailed(undefined);
      setAttempt((v) => v + 1);
    },
  };
}
