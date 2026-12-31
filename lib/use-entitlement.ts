"use client";

import { useEffect, useState } from "react";
import { useAuth } from "@/components/auth/auth-context";

export type EntitlementState = {
  loaded: boolean;
  isPremium: boolean;
  trialActive: boolean;
  trialUsed: boolean;
  trialMinutes: number;
};

const EMPTY_STATE: EntitlementState = {
  loaded: false,
  isPremium: false,
  trialActive: false,
  trialUsed: false,
  trialMinutes: 10,
};

const cache = new Map<string, EntitlementState>();
/**
 * When a cached answer stops being true: the end of the running trial or
 * subscription. Without this a page left open kept saying "trial active"
 * after the server had already ended it.
 */
const cacheValidUntil = new Map<string, number>();

function cached(userId: string): EntitlementState | undefined {
  const hit = cache.get(userId);
  if (!hit) return undefined;
  const until = cacheValidUntil.get(userId);
  if (until !== undefined && Date.now() >= until) {
    cache.delete(userId);
    cacheValidUntil.delete(userId);
    return undefined;
  }
  return hit;
}
const inflight = new Map<string, Promise<EntitlementState>>();

export function invalidateEntitlement(userId?: string | null) {
  if (userId) {
    cache.delete(userId);
    cacheValidUntil.delete(userId);
    inflight.delete(userId);
  } else {
    cache.clear();
    cacheValidUntil.clear();
    inflight.clear();
  }
}

async function fetchEntitlement(userId: string): Promise<EntitlementState> {
  const hit = cached(userId);
  if (hit) return hit;

  const existing = inflight.get(userId);
  if (existing) return existing;

  const promise = fetch("/api/premium/trial", { cache: "no-store" })
    .then(async (res) => {
      if (!res.ok) return { ...EMPTY_STATE, loaded: true };
      const json = await res.json();
      const d = json?.data;
      if (!json?.ok || !d) return { ...EMPTY_STATE, loaded: true };

      // A plan in its grace window is NOT premium any more (renew banner only).
      const isPremium = Boolean(d.isPremium || d.reason === "premium");
      const trialActive = Boolean(d.trial?.active);
      const trialUsed = Boolean(!isPremium && d.trial?.expiresAt && !trialActive);

      const next: EntitlementState = {
        loaded: true,
        isPremium,
        trialActive,
        trialUsed,
        trialMinutes: Number(d.trial_minutes ?? 10) || 10,
      };
      cache.set(userId, next);
      const endsAt = trialActive
        ? Date.parse(d.trial?.expiresAt ?? "")
        : isPremium
          ? Date.parse(d.subscription?.expires_at ?? "")
          : NaN;
      if (Number.isFinite(endsAt)) cacheValidUntil.set(userId, endsAt);
      else cacheValidUntil.delete(userId);
      return next;
    })
    .catch(() => ({ ...EMPTY_STATE, loaded: true }))
    .finally(() => {
      inflight.delete(userId);
    });

  inflight.set(userId, promise);
  return promise;
}

/**
 * Shared client hook for premium / free-trial status.
 * Makes zero network calls for anonymous visitors and deduplicates to one
 * fetch per signed-in user across header, mobile drawer, and trial banners.
 */
export function useEntitlement(): EntitlementState {
  const { user } = useAuth();
  const userId = user?.id ?? null;
  const [state, setState] = useState<EntitlementState>(() =>
    userId ? cached(userId) ?? EMPTY_STATE : { ...EMPTY_STATE, loaded: true }
  );

  useEffect(() => {
    if (!userId) {
      setState({ ...EMPTY_STATE, loaded: true });
      return;
    }
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | null = null;

    /* Re-ask the server the moment the trial / plan ends, so banners and the
       header flip to "ended" without a page reload. */
    const scheduleExpiry = () => {
      const until = cacheValidUntil.get(userId);
      if (until === undefined) return;
      const wait = Math.min(2_147_000_000, Math.max(1_000, until - Date.now() + 1_000));
      timer = setTimeout(() => {
        invalidateEntitlement(userId);
        void fetchEntitlement(userId).then((next) => {
          if (!alive) return;
          setState(next);
          scheduleExpiry();
        });
      }, wait);
    };

    const hit = cached(userId);
    if (hit) {
      setState(hit);
      scheduleExpiry();
    } else {
      setState(EMPTY_STATE);
      void fetchEntitlement(userId).then((next) => {
        if (!alive) return;
        setState(next);
        scheduleExpiry();
      });
    }
    return () => {
      alive = false;
      if (timer) clearTimeout(timer);
    };
  }, [userId]);

  return state;
}
