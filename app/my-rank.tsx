"use client";

import Link from "next/link";
import { useRef, useState, useSyncExternalStore } from "react";
import { ChevronRight, Pin, PinOff, ScanSearch, X } from "lucide-react";
import { findRanks, type Row } from "@/lib/board";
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

export function usePin() {
  return useSyncExternalStore(subscribe, readPin, () => null);
}

function PinButton({ id, handle }: { id: string; handle?: string }) {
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
      </button>
      {failed && <small role="alert">Storage is disabled on this browser.</small>}
    </>
  );
}

function Result({
  creator: c,
  back,
  pinned = false,
}: {
  creator: Row;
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
      <PinButton id={c.id} handle={c.handle} />
    </div>
  );
}

type Props = { back: string; rows: Row[] | null | undefined };

export function PinnedRank({ back, rows, retry }: Props & { retry: () => void }) {
  const id = usePin();
  if (!id || rows === undefined) return null;
  const creator = rows?.find((c) => c.id === id);
  return (
    <aside className="pinned-rank" aria-label="My rank">
      {creator ? (
        <Result creator={creator} back={back} pinned />
      ) : (
        <div className="rank-result">
          <span>
            {rows
              ? "No posts from your pinned creator in this period."
              : "Couldn’t load your rank."}
          </span>
          {!rows && (
            <button type="button" className="text-link" onClick={retry}>
              Retry
            </button>
          )}
          <PinButton id={id} />
        </div>
      )}
    </aside>
  );
}

export function FindRank({ back, rows: directory, load }: Props & { load: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [value, setValue] = useState("");
  const handle = handleFromInput(value);
  const rows = directory && findRanks(directory, handle);
  return (
    <>
      <button
        type="button"
        className="button find-rank"
        aria-haspopup="dialog"
        onClick={() => {
          load();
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
              <p>
                Search is unavailable.{" "}
                <button type="button" className="text-link" onClick={load}>
                  Try again
                </button>
              </p>
            ) : !rows.length ? (
              <p>No match in this period. Check the handle or select a longer period.</p>
            ) : (
              rows.map((c) => <Result key={c.id} creator={c} back={back} />)
            )}
          </div>
        </div>
      </dialog>
    </>
  );
}
