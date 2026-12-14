"use client";

import { useEffect, useState } from "react";
import { unpack, type Board } from "@/lib/board";

const storageKey = "flop.directory.v1";
let pending: Promise<Board> | undefined;
let memory: Board | undefined;

function cached() {
  if (memory) return memory;
  try {
    const saved = localStorage.getItem(storageKey);
    if (saved) memory = unpack(JSON.parse(saved));
  } catch {
    // Browsers with disabled storage still share the in-memory directory.
  }
  return memory;
}

async function download() {
  const res = await fetch("/api/board", { signal: AbortSignal.timeout(12000) });
  if (!res.ok) throw new Error("Directory unavailable");
  const payload = await res.json();
  const board = unpack(payload);
  if (memory && memory.through > board.through) return memory;
  memory = board;
  try {
    localStorage.setItem(storageKey, JSON.stringify(payload));
  } catch {
    // Storage quota is optional.
  }
  return board;
}

async function load(through: number) {
  const saved = cached();
  if (saved && saved.through >= through) return saved;
  for (let attempt = 0; attempt < 2; attempt++) {
    // Concurrent search, pin and pagination share one request. ISR may
    // return the previous scan once while it regenerates the directory.
    if (attempt) await new Promise((resolve) => setTimeout(resolve, 3000));
    pending ??= download().finally(() => {
      pending = undefined;
    });
    const board = await pending;
    if (board.through >= through) return board;
  }
  throw new Error("Directory still updating");
}

export function useDirectory(initial: Board, needed: boolean) {
  const [loaded, setLoaded] = useState<Board>();
  const [failed, setFailed] = useState<number>();
  const [attempt, setAttempt] = useState(0);
  const { through } = initial;
  const data = loaded && loaded.through >= through ? loaded : initial;
  const complete = data.rows.length === data.total;
  useEffect(() => {
    if (!needed || complete) return;
    let active = true;
    load(through).then(
      (board) => {
        if (active) setLoaded(board);
      },
      () => {
        if (active) setFailed(through);
      },
    );
    return () => {
      active = false;
    };
  }, [needed, complete, through, attempt]);
  return {
    data,
    directory: complete ? data.rows : failed === through ? null : undefined,
    retry() {
      setFailed(undefined);
      setAttempt((v) => v + 1);
    },
  };
}
