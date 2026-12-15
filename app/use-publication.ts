"use client";

import { useEffect, useState } from "react";
import { watchPublication } from "@/lib/publication";

export function usePublication<T extends { through: number }>(initial: T, load: () => Promise<T>) {
  const [live, setLive] = useState<T>();
  const current = live && live.through > initial.through ? live : initial;
  const { through } = current;
  useEffect(() => watchPublication(through, load, setLive), [through, load]);
  return current;
}
