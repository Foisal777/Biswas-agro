"use client";

/**
 * Shared, deliberately small form primitives for every auth screen.
 *
 * One place for the input / password / button / alert look so /login,
 * /signup, /forgot-password and the admin door can never drift apart.
 * Nothing here talks to Supabase — these are presentation only.
 */

import { useId, useState } from "react";
import type { InputHTMLAttributes, ReactNode } from "react";
import { AlertCircle, CheckCircle2, Eye, EyeOff, Info, Loader2 } from "lucide-react";
import type { LucideIcon } from "lucide-react";

const inputBase =
  "w-full rounded-xl border bg-white px-3.5 py-2.5 text-[14.5px] text-[#1d2a1f] placeholder:text-[#9aa596] " +
  "outline-none transition focus:ring-4 disabled:bg-[#f4f1e7] disabled:text-[#8b9587]";

/* ─────────────────────────── alert ─────────────────────────── */

export type AlertTone = "error" | "success" | "info";

const ALERT: Record<AlertTone, { box: string; Icon: LucideIcon }> = {
  error: { box: "border-[#f0c6bb] bg-[#fdf2ef] text-[#8f2f18]", Icon: AlertCircle },
  success: { box: "border-[#bfe0cb] bg-[#f0fbf4] text-[#14663f]", Icon: CheckCircle2 },
  info: { box: "border-[#d9d3bd] bg-[#fbf8ee] text-[#5c5a44]", Icon: Info },
};

export function Alert({ tone = "error", children }: { tone?: AlertTone; children: ReactNode }) {
  const { box, Icon } = ALERT[tone];
  return (
    <div
      role={tone === "error" ? "alert" : "status"}
      className={`flex items-start gap-2.5 rounded-xl border px-3.5 py-3 text-[12.5px] leading-relaxed ${box}`}
    >
      <Icon className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
      <div className="min-w-0 break-words">{children}</div>
    </div>
  );
}

/* ─────────────────────────── fields ─────────────────────────── */

type FieldShell = {
  label: string;
  hint?: ReactNode;
  error?: string | null;
  icon?: ReactNode;
  trailing?: ReactNode;
};

type TextFieldProps = FieldShell & Omit<InputHTMLAttributes<HTMLInputElement>, "className">;

export function TextField({ label, hint, error, icon, trailing, id, ...rest }: TextFieldProps) {
  const autoId = useId();
  const fieldId = id ?? autoId;
  const describedBy = [hint ? `${fieldId}-hint` : null, error ? `${fieldId}-error` : null]
    .filter(Boolean)
    .join(" ");

  return (
    <div>
      <label htmlFor={fieldId} className="mb-1.5 block text-[12.5px] font-semibold text-[#41503c]">
        {label}
      </label>
      <div className="relative">
        {icon ? (
          <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[#8b9587]">
            {icon}
          </span>
        ) : null}
        <input
          id={fieldId}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy || undefined}
          className={`${inputBase} ${icon ? "pl-10" : ""} ${trailing ? "pr-11" : ""} ${
            error ? "border-[#e0a08e] focus:border-[#c4633f] focus:ring-[#c4633f]/15" : "border-[#dfd8c2] focus:border-[#1f7a4d] focus:ring-[#1f7a4d]/15"
          }`}
          {...rest}
        />
        {trailing ? <span className="absolute right-1.5 top-1/2 -translate-y-1/2">{trailing}</span> : null}
      </div>
      {hint && !error ? (
        <p id={`${fieldId}-hint`} className="mt-1.5 text-[11.5px] text-[#7d8a77]">
          {hint}
        </p>
      ) : null}
      {error ? (
        <p id={`${fieldId}-error`} className="mt-1.5 flex items-center gap-1 text-[11.5px] font-medium text-[#a33c22]">
          <AlertCircle className="h-3 w-3" aria-hidden /> {error}
        </p>
      ) : null}
    </div>
  );
}

type PasswordFieldProps = Omit<TextFieldProps, "type" | "trailing">;

export function PasswordField({ label, hint, icon, ...rest }: PasswordFieldProps) {
  const [shown, setShown] = useState(false);
  return (
    <TextField
      {...rest}
      label={label}
      hint={hint}
      icon={icon}
      type={shown ? "text" : "password"}
      trailing={
        <button
          type="button"
          onClick={() => setShown((v) => !v)}
          aria-label={shown ? "পাসওয়ার্ড লুকান" : "পাসওয়ার্ড দেখুন"}
          aria-pressed={shown}
          className="grid h-9 w-9 place-items-center rounded-lg text-[#7d8a77] transition hover:bg-[#f3efe2] hover:text-[#26301f]"
        >
          {shown ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
        </button>
      }
    />
  );
}

/* ─────────────────────────── buttons ─────────────────────────── */

export function SubmitButton({
  pending,
  children,
  pendingLabel = "অনুগ্রহ করে অপেক্ষা করুন…",
}: {
  pending: boolean;
  children: ReactNode;
  pendingLabel?: string;
}) {
  return (
    <button
      type="submit"
      disabled={pending}
      className="group relative inline-flex w-full items-center justify-center gap-2 overflow-hidden rounded-xl bg-[#1f7a4d] px-4 py-3 text-[14.5px] font-semibold text-white shadow-sm transition hover:bg-[#196742] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1f7a4d] disabled:cursor-not-allowed disabled:bg-[#8fb3a1]"
    >
      {pending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}
      {pending ? pendingLabel : children}
    </button>
  );
}

export function FormDivider({ children }: { children: ReactNode }) {
  return (
    <div className="my-4 flex items-center gap-3 text-[11.5px] font-medium text-[#98a191]">
      <span className="h-px flex-1 bg-[#e7dfc8]" />
      {children}
      <span className="h-px flex-1 bg-[#e7dfc8]" />
    </div>
  );
}

export function GoogleButton({ onClick, disabled }: { onClick: () => void; disabled?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="inline-flex w-full items-center justify-center gap-2.5 rounded-xl border border-[#dfd8c2] bg-white px-4 py-2.5 text-[13.5px] font-semibold text-[#33402f] transition hover:bg-[#fbf8ee] disabled:cursor-not-allowed disabled:opacity-60"
    >
      <svg viewBox="0 0 24 24" className="h-4 w-4" aria-hidden focusable="false">
        <path fill="#4285F4" d="M23.5 12.3c0-.8-.1-1.6-.2-2.3H12v4.5h6.5a5.6 5.6 0 0 1-2.4 3.7v3h3.8c2.2-2 3.6-5 3.6-8.9Z" />
        <path fill="#34A853" d="M12 24c3.2 0 5.9-1 7.9-2.8l-3.8-3a7.2 7.2 0 0 1-10.7-3.8H1.4v3.1A12 12 0 0 0 12 24Z" />
        <path fill="#FBBC05" d="M5.4 14.4a7.2 7.2 0 0 1 0-4.6V6.7H1.4a12 12 0 0 0 0 10.7l4-3Z" />
        <path fill="#EA4335" d="M12 4.8c1.8 0 3.3.6 4.6 1.8l3.4-3.4A12 12 0 0 0 1.4 6.7l4 3.1A7.2 7.2 0 0 1 12 4.8Z" />
      </svg>
      Google দিয়ে চালিয়ে যান
    </button>
  );
}
