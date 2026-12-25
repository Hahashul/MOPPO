"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { CalendarIcon } from "lucide-react";
import { cn } from "cn";
import { Input } from "@/frontend/components/ui/input";
import { indiaToday } from "@/frontend/features/stock/format";
import { isIsoDate, parseDate, prettyDate, slashDate } from "./date-parse";

type Props = Omit<React.ComponentProps<"input">, "value" | "defaultValue" | "onChange" | "type" | "min" | "max"> & {
  /** ISO "yyyy-mm-dd", or "". Text that isn't a date is passed up as typed, so the server refuses the save. */
  value?: string;
  defaultValue?: string;
  onChange?: (value: string) => void;
  /** Names the calendar button. */
  label: string;
  min?: string;
  max?: string;
  /** A list or report filter: keep the last good date, and put the message under the row. */
  filter?: boolean;
  /** Width of the whole box; `className` styles the text field. */
  wrapClassName?: string;
};

/** Every full date: a text box that reads day first, with the browser's calendar behind a button. */
export function DateBox({ value, defaultValue = "", onChange, label, min, max, filter, wrapClassName, className, name, id, disabled, onBlur, onFocus, onKeyDown, ...props }: Props) {
  const auto = useId();
  const boxId = id ?? auto;
  const [own, setOwn] = useState(defaultValue);
  const current = value ?? own;
  const [typed, setTyped] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [focused, setFocused] = useState(false);
  const [seen, setSeen] = useState(current);
  const [sent, setSent] = useState(current);
  const box = useRef<HTMLInputElement>(null);
  const calendar = useRef<HTMLInputElement>(null);

  // Changed from outside (reset, another field, the calendar): drop what was typed.
  if (seen !== current) {
    setSeen(current);
    if (current !== sent) {
      setSent(current);
      setTyped(null);
      setError(null);
    }
  }

  useLayoutEffect(() => {
    if (focused) box.current?.select();
  }, [focused]);
  // A wrong date also stops a native form from submitting the old one.
  useEffect(() => box.current?.setCustomValidity(error ?? ""), [error]);

  function emit(next: string) {
    setSent(next);
    if (next === current) return;
    setOwn(next);
    onChange?.(next);
  }

  function commit(text: string) {
    if (!text.trim()) {
      setTyped(null);
      setError(null);
      return emit("");
    }
    const today = indiaToday();
    const read = parseDate(text, { today, min, max });
    if ("error" in read) {
      setTyped(text);
      setError(read.error);
      if (!filter) emit(text);
      return;
    }
    setTyped(null);
    const future = max === today && read.iso > today;
    setError(future ? "Can't be in the future." : null);
    if (!(filter && future)) emit(read.iso);
  }

  function openCalendar() {
    calendar.current?.showPicker();
  }

  const shown = typed ?? (focused ? slashDate(current) : prettyDate(current));

  return (
    <span className={cn("relative block", wrapClassName)}>
      <span className="relative block">
        <Input
          {...props}
          ref={box}
          id={boxId}
          type="text"
          inputMode="text"
          autoComplete="off"
          placeholder="dd/mm/yyyy"
          disabled={disabled}
          value={shown}
          className={cn("pr-9", className)}
          aria-invalid={props["aria-invalid"] || Boolean(error) || undefined}
          aria-describedby={cn(props["aria-describedby"], error && `${boxId}-typed`) || undefined}
          onChange={(e) => {
            const text = e.target.value;
            setTyped(text);
            // A whole ISO date (paste, autofill) is complete as it stands.
            if (isIsoDate(text)) commit(text);
          }}
          onFocus={(e) => {
            setFocused(true);
            onFocus?.(e);
          }}
          onBlur={(e) => {
            setFocused(false);
            if (typed !== null) commit(typed);
            onBlur?.(e);
          }}
          onKeyDown={(e) => {
            if (e.altKey && e.key === "ArrowDown") {
              e.preventDefault();
              openCalendar();
            } else if (e.key === "Enter" && typed !== null) {
              commit(typed);
            }
            onKeyDown?.(e);
          }}
        />
        <button
          type="button"
          disabled={disabled}
          aria-label={`Open calendar for ${label}`}
          onClick={openCalendar}
          className="absolute inset-y-0 right-0 flex w-9 items-center justify-center rounded-r-lg text-muted-foreground outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50"
        >
          <CalendarIcon className="size-4" aria-hidden="true" />
        </button>
        <input
          ref={calendar}
          type="date"
          tabIndex={-1}
          aria-hidden="true"
          value={isIsoDate(current) ? current : ""}
          min={min}
          max={max}
          onChange={(e) => commit(e.target.value)}
          className="pointer-events-none absolute right-0 bottom-0 h-0 w-0 opacity-0 dark:scheme-dark"
        />
      </span>
      {name && <input type="hidden" name={name} value={current} />}
      {error && (
        <span id={`${boxId}-typed`} role="alert" className={cn("block pt-1 text-xs font-normal text-destructive", filter && "absolute top-full left-0 z-10 whitespace-nowrap")}>
          {error}
        </span>
      )}
    </span>
  );
}
