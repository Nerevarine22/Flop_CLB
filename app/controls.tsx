"use client";

import { useEffect, useRef } from "react";
import { Search, SlidersHorizontal, X } from "lucide-react";
import type { Filters, SortKey } from "@/lib/board";

export function XLogo() {
  return (
    <svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden="true">
      <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817-5.967 6.817H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
    </svg>
  );
}

export function PopUp({
  title,
  label,
  buttonClass,
  children,
}: {
  title: string;
  label: React.ReactNode;
  buttonClass: string;
  children: React.ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  return (
    <>
      <button
        className={buttonClass}
        aria-label={typeof label === "string" ? undefined : title}
        aria-haspopup="dialog"
        onClick={() => dialog.current?.showModal()}
      >
        {label}
      </button>
      <dialog
        ref={dialog}
        aria-label={title}
        onClose={() => dialog.current?.querySelector("form")?.reset()}
        onClick={(event) => {
          if (event.target === event.currentTarget) dialog.current?.close();
        }}
      >
        <div className="dialog-inner">
          <div className="dialog-head">
            <h2>{title}</h2>
            <button aria-label="Close" onClick={() => dialog.current?.close()}>
              <X size={21} />
            </button>
          </div>
          {children}
        </div>
      </dialog>
    </>
  );
}

export function Tools({
  filters,
  apply,
}: {
  filters: Filters;
  apply: (next: Partial<Filters>) => void;
}) {
  const { q: value, posts, views, sort, ascending } = filters;
  const order = sort + (ascending ? "-asc" : "-desc");
  const input = useRef<HTMLInputElement>(null);
  const active = Number(posts > 0) + Number(views > 0) + Number(order !== "score-desc");
  useEffect(() => {
    const shortcut = (e: KeyboardEvent) => {
      if (
        e.key === "/" &&
        !(e.target instanceof HTMLInputElement) &&
        !document.querySelector("dialog[open]")
      ) {
        e.preventDefault();
        input.current?.focus();
      }
    };
    document.addEventListener("keydown", shortcut);
    return () => document.removeEventListener("keydown", shortcut);
  }, []);
  const search = (q: string) => apply({ q });
  return (
    <div className="tools">
      <div className="search">
        <Search size={18} />
        <input
          type="text"
          role="searchbox"
          ref={input}
          aria-label="Search creators"
          placeholder="Search creators"
          autoComplete="off"
          value={value}
          onChange={(e) => search(e.target.value)}
        />
        {value ? (
          <button
            aria-label="Clear search"
            onClick={() => {
              search("");
              input.current?.focus();
            }}
          >
            <X size={16} />
          </button>
        ) : (
          <kbd>/</kbd>
        )}
      </div>
      <PopUp
        title="Filters"
        buttonClass={"button filters" + (active ? " applied" : "")}
        label={
          <>
            <SlidersHorizontal size={17} />
            <span>Filters</span>
            {active > 0 && <b>{active}</b>}
          </>
        }
      >
        <form
          key={posts + ":" + views + ":" + order}
          onSubmit={(event) => {
            event.preventDefault();
            const form = event.currentTarget;
            const values = new FormData(form);
            const [key, direction] = String(values.get("order")).split("-");
            apply({
              posts: Number(values.get("posts")),
              views: Number(values.get("views")),
              sort: key as SortKey,
              ascending: direction === "asc",
            });
            form.closest("dialog")?.close();
          }}
        >
          <p>Filter the list while keeping each creator’s all-time rank.</p>
          <label>
            Minimum posts
            <input
              type="number"
              name="posts"
              min={0}
              max={1000000}
              defaultValue={posts || ""}
              placeholder="0"
            />
          </label>
          <label>
            Minimum impressions
            <input
              type="number"
              name="views"
              min={0}
              max={1000000000000}
              defaultValue={views || ""}
              placeholder="0"
            />
          </label>
          <label>
            Sort by
            <select name="order" defaultValue={order}>
              <option value="score-desc">Score · highest first</option>
              <option value="score-asc">Score · lowest first</option>
              <option value="posts-desc">Posts · highest first</option>
              <option value="posts-asc">Posts · lowest first</option>
              <option value="views-desc">Impressions · highest first</option>
              <option value="views-asc">Impressions · lowest first</option>
              <option value="smartFollowers-desc">Smart followers · highest first</option>
              <option value="smartFollowers-asc">Smart followers · lowest first</option>
            </select>
          </label>
          <div className="dialog-actions">
            <button
              type="button"
              onClick={(e) => {
                const form = e.currentTarget.form!;
                apply({ posts: 0, views: 0, sort: "score", ascending: false });
                form.closest("dialog")?.close();
              }}
            >
              Reset
            </button>
            <button className="button primary">Apply filters</button>
          </div>
        </form>
      </PopUp>
    </div>
  );
}
