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
const inflight = new Map<string, Promise<EntitlementState>>();

export function invalidateEntitlement(userId?: string | null) {
  if (userId) {
    cache.delete(userId);
    inflight.delete(userId);
  } else {
    cache.clear();
    inflight.clear();
  }
}

async function fetchEntitlement(userId: string): Promise<EntitlementState> {
  const hit = cache.get(userId);
  if (hit) return hit;

  const existing = inflight.get(userId);
  if (existing) return existing;

  const promise = fetch("/api/premium/trial", { cache: "no-store" })
    .then(async (res) => {
      if (!res.ok) return { ...EMPTY_STATE, loaded: true };
      const json = await res.json();
      const d = json?.data;
      if (!json?.ok || !d) return { ...EMPTY_STATE, loaded: true };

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
    userId ? cache.get(userId) ?? EMPTY_STATE : { ...EMPTY_STATE, loaded: true }
  );

  useEffect(() => {
    if (!userId) {
      setState({ ...EMPTY_STATE, loaded: true });
      return;
    }
    const cached = cache.get(userId);
    if (cached) {
      setState(cached);
      return;
    }
    setState(EMPTY_STATE);
    let alive = true;
    void fetchEntitlement(userId).then((next) => {
      if (alive) setState(next);
    });
    return () => {
      alive = false;
    };
  }, [userId]);

  return state;
}
