"use client";

/**
 * Shared form primitives for every auth screen.
 *
 * Presentation only — nothing here talks to Supabase. The look is deliberately
 * quiet and expensive: tall fields, a single green accent, one shadow layer,
 * and motion that only ever uses transform/opacity so it stays smooth on a
 * cheap phone and stops under prefers-reduced-motion.
 */

import { useId, useState } from "react";
import type { InputHTMLAttributes, ReactNode } from "react";
import { AlertCircle, CheckCircle2, Eye, EyeOff, Info, Loader2 } from "lucide-react";
import type { LucideIcon } from "lucide-react";

/* ─────────────────────────── alert ─────────────────────────── */

export type AlertTone = "error" | "success" | "info";

const ALERT: Record<AlertTone, { box: string; Icon: LucideIcon }> = {
  error: { box: "border-[#f1c7bc] bg-[#fdf3f0] text-[#8d2d16]", Icon: AlertCircle },
  success: { box: "border-[#bfe0cb] bg-[#effbf4] text-[#12603c]", Icon: CheckCircle2 },
  info: { box: "border-[#ddd6bf] bg-[#fbf8ee] text-[#5c5a44]", Icon: Info },
};

export function Alert({ tone = "error", children }: { tone?: AlertTone; children: ReactNode }) {
  const { box, Icon } = ALERT[tone];
  return (
    <div
      role={tone === "error" ? "alert" : "status"}
      className={`flex items-start gap-2.5 rounded-2xl border px-3.5 py-3 text-[12.5px] leading-relaxed ${box}`}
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

const INPUT =
  "peer h-12 w-full rounded-2xl border bg-[#fcfbf6] px-3.5 text-[14.5px] text-[#17251b] " +
  "placeholder:text-[#a3ad9d] outline-none transition-[border-color,box-shadow,background-color] duration-200 " +
  "disabled:cursor-not-allowed disabled:bg-[#f4f1e7] disabled:text-[#8b9587]";

export function TextField({ label, hint, error, icon, trailing, id, ...rest }: TextFieldProps) {
  const autoId = useId();
  const fieldId = id ?? autoId;
  const describedBy = [hint ? `${fieldId}-hint` : null, error ? `${fieldId}-error` : null]
    .filter(Boolean)
    .join(" ");

  return (
    <div>
      <label
        htmlFor={fieldId}
        className="mb-1.5 block text-[12px] font-semibold tracking-wide text-[#46543f]"
      >
        {label}
      </label>
      <div className="relative">
        {icon ? (
          <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-[#78716c] transition-colors peer-focus:text-[#c2410c]">
            {icon}
          </span>
        ) : null}
        <input
          id={fieldId}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy || undefined}
          className={`${INPUT} ${icon ? "pl-11" : ""} ${trailing ? "pr-12" : ""} ${
            error
              ? "border-[#e3a390] bg-[#fdf7f5] focus:border-[#c4633f] focus:ring-4 focus:ring-[#c4633f]/12"
              : "border-[#e2d8c9] hover:border-[#b8ab99] focus:border-[#c2410c] focus:bg-white focus:ring-4 focus:ring-[#c2410c]/15"
          }`}
          {...rest}
        />
        {trailing ? <span className="absolute right-1.5 top-1/2 -translate-y-1/2">{trailing}</span> : null}
      </div>
      {hint && !error ? (
        <p id={`${fieldId}-hint`} className="mt-1.5 text-[11.5px] leading-relaxed text-[#7d8a77]">
          {hint}
        </p>
      ) : null}
      {error ? (
        <p
          id={`${fieldId}-error`}
          className="mt-1.5 flex items-center gap-1 text-[11.5px] font-medium text-[#a33c22]"
        >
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
          className="grid h-9 w-9 place-items-center rounded-xl text-[#78716c] transition hover:bg-[#f0ece0] hover:text-[#1d2a1f]"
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
      className="group relative mt-1 inline-flex h-12 w-full items-center justify-center gap-2 overflow-hidden rounded-2xl bg-gradient-to-b from-[#c2410c] to-[#9a3412] px-4 text-[14.5px] font-semibold text-white shadow-[0_10px_24px_-12px_rgba(194,65,12,.38),inset_0_1px_0_rgba(255,255,255,.18)] transition-[transform,box-shadow,filter] duration-200 hover:-translate-y-px hover:shadow-[0_16px_30px_-14px_rgba(154,52,18,.44),inset_0_1px_0_rgba(255,255,255,.22)] active:translate-y-0 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#c2410c] disabled:cursor-not-allowed disabled:opacity-60 disabled:hover:translate-y-0"
    >
      {/* sheen that sweeps on hover — one transform, no layout work */}
      <span
        aria-hidden
        className="pointer-events-none absolute inset-0 -translate-x-full bg-gradient-to-r from-transparent via-white/18 to-transparent transition-transform duration-700 group-hover:translate-x-full"
      />
      {pending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}
      <span className="relative">{pending ? pendingLabel : children}</span>
    </button>
  );
}

export function FormDivider({ children }: { children: ReactNode }) {
  return (
    <div className="my-5 flex items-center gap-3 text-[11px] font-medium uppercase tracking-wider text-[#9aa791]">
      <span className="h-px flex-1 bg-gradient-to-r from-transparent to-[#e2dbc6]" />
      {children}
      <span className="h-px flex-1 bg-gradient-to-l from-transparent to-[#e2dbc6]" />
    </div>
  );
}

export function FacebookButton({ onClick, disabled }: { onClick: () => void; disabled?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-2xl bg-[#1877F2] px-3 text-[13px] font-semibold text-white shadow-[0_1px_0_rgba(255,255,255,.25)_inset] transition hover:bg-[#166FE0] disabled:cursor-not-allowed disabled:opacity-60"
    >
      <svg viewBox="0 0 24 24" className="h-4 w-4" aria-hidden focusable="false">
        <path
          fill="currentColor"
          d="M22 12.06C22 6.5 17.52 2 12 2S2 6.5 2 12.06c0 5 3.66 9.15 8.44 9.94v-7.03H7.9v-2.91h2.54V9.85c0-2.51 1.49-3.9 3.77-3.9 1.09 0 2.24.2 2.24.2v2.46h-1.26c-1.24 0-1.63.78-1.63 1.57v1.88h2.78l-.45 2.91h-2.33V22c4.78-.79 8.44-4.94 8.44-9.94Z"
        />
      </svg>
      ফেসবুক
    </button>
  );
}

export function GoogleButton({ onClick, disabled }: { onClick: () => void; disabled?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="inline-flex h-12 w-full items-center justify-center gap-2.5 rounded-2xl border border-[#e2dbc6] bg-white px-4 text-[13.5px] font-semibold text-[#2f3d2b] shadow-[0_1px_0_rgba(255,255,255,.9)_inset] transition hover:border-[#d3cbb0] hover:bg-[#fcfbf6] disabled:cursor-not-allowed disabled:opacity-60"
    >
      <svg viewBox="0 0 24 24" className="h-4 w-4" aria-hidden focusable="false">
        <path fill="#4285F4" d="M23.5 12.3c0-.8-.1-1.6-.2-2.3H12v4.5h6.5a5.6 5.6 0 0 1-2.4 3.7v3h3.8c2.2-2 3.6-5 3.6-8.9Z" />
        <path fill="#34A853" d="M12 24c3.2 0 5.9-1 7.9-2.8l-3.8-3a7.2 7.2 0 0 1-10.7-3.8H1.4v3.1A12 12 0 0 0 12 24Z" />
        <path fill="#FBBC05" d="M5.4 14.4a7.2 7.2 0 0 1 0-4.6V6.7H1.4a12 12 0 0 0 0 10.7l4-3Z" />
        <path fill="#EA4335" d="M12 4.8c1.8 0 3.3.6 4.6 1.8l3.4-3.4A12 12 0 0 0 1.4 6.7l4 3.1A7.2 7.2 0 0 1 12 4.8Z" />
      </svg>
      গুগল
    </button>
  );
}
