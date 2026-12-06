"use client";

import { useState, type ComponentProps } from "react";
import { AlertCircle, Eye, EyeOff } from "lucide-react";
import { Input } from "@/frontend/components/ui/input";

type Props = Omit<ComponentProps<typeof Input>, "type">;

/**
 * Password field per the "Password field standard" in UI_HANDOFF: show/hide toggle inside the field that
 * keeps focus, caret and value, plus a Caps Lock hint under it.
 */
export function PasswordInput({ id, className, onKeyDown, onKeyUp, onBlur, ...props }: Props) {
  const [visible, setVisible] = useState(false);
  const [capsLock, setCapsLock] = useState(false);
  const hintId = `${id}-caps`;

  function readCaps(e: React.KeyboardEvent<HTMLInputElement>) {
    setCapsLock(e.getModifierState("CapsLock"));
  }

  const describedBy = [props["aria-describedby"], capsLock ? hintId : undefined]
    .filter(Boolean)
    .join(" ");

  return (
    <div className="flex flex-col gap-2">
      <div className="relative">
        <Input
          {...props}
          id={id}
          type={visible ? "text" : "password"}
          className={["pr-12", className].filter(Boolean).join(" ")}
          aria-describedby={describedBy || undefined}
          onKeyDown={(e) => {
            readCaps(e);
            onKeyDown?.(e);
          }}
          onKeyUp={(e) => {
            readCaps(e);
            onKeyUp?.(e);
          }}
          onBlur={(e) => {
            setCapsLock(false);
            onBlur?.(e);
          }}
        />
        <button
          type="button"
          tabIndex={-1}
          aria-label={visible ? "Hide password" : "Show password"}
          aria-pressed={visible}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => setVisible((v) => !v)}
          className="absolute inset-y-0 right-0 flex size-10 items-center justify-center rounded-md text-muted-foreground/60 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
        >
          {visible ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
        </button>
      </div>
      <p id={hintId} aria-live="polite" className="flex items-center gap-1 text-xs text-warning empty:hidden">
        {capsLock ? (
          <>
            <AlertCircle className="size-3" aria-hidden="true" /> Caps Lock is on — passwords are
            case-sensitive.
          </>
        ) : null}
      </p>
    </div>
  );
}
