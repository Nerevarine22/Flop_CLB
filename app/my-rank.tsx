"use client";

import Link from "next/link";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { ChevronRight, Pin, PinOff, ScanSearch, X } from "lucide-react";
import type { RankResult } from "@/lib/leaderboard";
import { handleFromInput } from "@/lib/insights";
import Avatar from "./avatar";
import "./my-rank.css";

const storageKey = "flop.pinnedCreator";
const changeEvent = "flop-pin-change";
const number = new Intl.NumberFormat("en-US");

function subscribe(update: () => void) {
  window.addEventListener("storage", update);
  window.addEventListener(changeEvent, update);
  return () => {
    window.removeEventListener("storage", update);
    window.removeEventListener(changeEvent, update);
  };
}

function readPin() {
  try {
    const id = localStorage.getItem(storageKey);
    return id && /^[1-9]\d{0,19}$/.test(id) ? id : null;
  } catch {
    return null;
  }
}

function usePin() {
  return useSyncExternalStore(subscribe, readPin, () => null);
}

export function PinButton({
  id,
  compact = false,
  handle,
}: {
  id: string;
  compact?: boolean;
  handle?: string;
}) {
  const pinned = usePin() === id;
  const [failed, setFailed] = useState(false);
  const label = pinned ? "Unpin rank" : "Pin my rank";
  function toggle() {
    try {
      if (pinned) localStorage.removeItem(storageKey);
      else localStorage.setItem(storageKey, id);
      window.dispatchEvent(new Event(changeEvent));
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }
  return (
    <>
      <button
        type="button"
        className="pin-rank"
        aria-label={handle ? label + " for @" + handle : label}
        title={label}
        aria-pressed={pinned}
        onClick={toggle}
      >
        {pinned ? <PinOff size={16} /> : <Pin size={16} />}
        {!compact && (pinned ? "Pinned" : "Pin my rank")}
      </button>
      {failed && <small role="alert">Storage is disabled on this browser.</small>}
    </>
  );
}

function useRanks(params: string, through: number) {
  const [response, setResponse] = useState<{ params: string; rows: RankResult[] | null }>();
  useEffect(() => {
    if (!params) return;
    const controller = new AbortController();
    const timer = setTimeout(
      async () => {
        try {
          const res = await fetch("/api/rank?" + params, { signal: controller.signal });
          if (!res.ok) throw new Error();
          const rows: RankResult[] = await res.json();
          if (!controller.signal.aborted) setResponse({ params, rows });
        } catch {
          if (!controller.signal.aborted) setResponse({ params, rows: null });
        }
      },
      params.startsWith("q=") ? 220 : 0,
    );
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [params, through]);
  return response?.params === params ? response.rows : undefined;
}

function Result({
  creator: c,
  back,
  pinned = false,
}: {
  creator: RankResult;
  back: string;
  pinned?: boolean;
}) {
  const selected = usePin() === c.id;
  return (
    <div className="rank-result">
      <Link href={`/creator/${c.id}?back=${encodeURIComponent(back)}`} prefetch={false}>
        <Avatar handle={c.handle} src={c.avatarUrl} size={36} />
        <span className="identity">
          {selected && <small>{pinned ? "My rank" : "Pinned"}</small>}
          <strong>@{c.handle}</strong>
        </span>
        <span className="rank-numbers">
          <b>{c.rank === null ? "Unranked" : "#" + number.format(c.rank)}</b>
          <span>{c.score === null ? "Pending" : number.format(c.score) + " pts"}</span>
        </span>
        <ChevronRight size={16} />
      </Link>
      <PinButton id={c.id} handle={c.handle} compact />
    </div>
  );
}

type Props = { back: string; through: number };

export function PinnedRank({ back, through }: Props) {
  const id = usePin();
  const rows = useRanks(id ? "id=" + id : "", through);
  if (!id || rows === undefined) return null;
  return (
    <aside className="pinned-rank" aria-label="My rank">
      {rows?.[0] ? (
        <Result creator={rows[0]} back={back} pinned />
      ) : (
        <div className="rank-result">
          <span>{rows ? "Pinned creator is no longer ranked." : "Couldn’t load your rank."}</span>
          <PinButton id={id} compact />
        </div>
      )}
    </aside>
  );
}

export function FindRank({ back, through }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [value, setValue] = useState("");
  const handle = handleFromInput(value);
  const rows = useRanks(handle ? "q=" + handle : "", through);
  return (
    <>
      <button
        type="button"
        className="button find-rank"
        aria-haspopup="dialog"
        onClick={() => {
          dialog.current?.showModal();
          input.current?.focus();
        }}
      >
        <ScanSearch size={18} /> Find My Rank
      </button>
      <dialog
        ref={dialog}
        aria-label="Find My Rank"
        className="rank-dialog"
        onClose={() => setValue("")}
        onClick={(e) => {
          if (e.target === dialog.current) dialog.current.close();
        }}
      >
        <div className="dialog-inner">
          <div className="dialog-head">
            <h2>Find My Rank</h2>
            <button aria-label="Close" onClick={() => dialog.current?.close()}>
              <X size={20} />
            </button>
          </div>
          <p>
            Enter your X handle or profile link. Pin one account to keep its rank above the
            leaderboard on this browser.
          </p>
          <input
            ref={input}
            type="search"
            aria-label="X handle or profile link"
            placeholder="@username or x.com/username"
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            maxLength={256}
            value={value}
            onChange={(e) => setValue(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && rows?.[0]?.handle.toLowerCase() === handle)
                dialog.current?.querySelector<HTMLAnchorElement>(".rank-result a")?.click();
            }}
          />
          <div aria-live="polite">
            {!value.trim() || value.trim() === "@" ? null : !handle ? (
              <p>Use a valid X handle or profile link.</p>
            ) : rows === undefined ? (
              <p>Looking up your rank…</p>
            ) : !rows ? (
              <p>Search is unavailable. Please try again.</p>
            ) : !rows.length ? (
              <p>No match yet. Check the handle or try again after the next scan.</p>
            ) : (
              rows.map((c) => <Result key={c.id} creator={c} back={back} />)
            )}
          </div>
        </div>
      </dialog>
    </>
  );
}
