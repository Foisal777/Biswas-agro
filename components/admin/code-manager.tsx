"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Ban,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  Loader2,
  Search,
  Send,
  Ticket,
  Trash2,
  UserMinus,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import { useToast } from "@/lib/toast";
import { BiText } from "@/components/i18n/bi-text";
import type { AccessCodeItem } from "@/lib/access-codes";
import {
  ACCESS_CODE_MAX_DEVICES_LIMIT,
  ACCESS_CODE_MAX_USES_LIMIT,
} from "@/lib/access-code-limits";
import {
  ACCESS_DURATION_MAX,
  ACCESS_DURATION_PRESETS,
  ACCESS_DURATION_UNITS,
  ACCESS_DURATION_UNIT_LABELS,
  formatAccessDurationBn,
  formatAccessDurationEn,
  parseAccessDuration,
  type AccessDurationUnit,
} from "@/lib/access-duration";
import { useAdminAccess } from "./admin-access-context";

export type AccessCodeRow = AccessCodeItem;

type UserLookup = {
  id: string;
  full_name: string | null;
  email: string | null;
  phone: string | null;
  role: string;
};

const STATUS_META: Record<string, { bn: string; en: string; cls: string }> = {
  unused: { bn: "অব্যবহৃত", en: "Unused", cls: "bg-leaf-600/15 text-leaf-800" },
  used: { bn: "ব্যবহৃত", en: "Used", cls: "bg-sky-500/15 text-sky-800" },
  revoked: { bn: "বাতিল", en: "Revoked", cls: "bg-red-500/15 text-red-700" },
  expired: { bn: "মেয়াদোত্তীর্ণ", en: "Expired", cls: "bg-amber-500/15 text-amber-800" },
};

function displayUser(u: { full_name: string | null; email: string | null; phone: string | null }) {
  return u.full_name?.trim() || u.phone?.trim() || u.email?.trim() || "অজানা ইউজার";
}

export function CodeManager({
  initial,
  plans,
  dbReady,
}: {
  initial: AccessCodeRow[];
  plans: { id: string; label: string; max_devices: number; duration_days: number }[];
  dbReady: boolean;
}) {
  const router = useRouter();
  const { success, error: errorToast } = useToast();
  const { canDelete, openRequestModal } = useAdminAccess();
  const [rows, setRows] = useState<AccessCodeRow[]>(initial);
  const [count, setCount] = useState(20);
  const [planId, setPlanId] = useState(plans[0]?.id ?? "");
  const [validDays, setValidDays] = useState(180);
  const [maxUses, setMaxUses] = useState(Math.max(1, plans[0]?.max_devices ?? 1));
  const [deviceLimit, setDeviceLimit] = useState(Math.max(1, plans[0]?.max_devices ?? 2));
  const [useCustomDuration, setUseCustomDuration] = useState(false);
  const [durationValue, setDurationValue] = useState<number>(1);
  const [durationUnit, setDurationUnit] = useState<AccessDurationUnit>("day");
  const [loading, setLoading] = useState(false);
  const [fresh, setFresh] = useState<string[]>([]);

  const [filter, setFilter] = useState<"all" | "unused" | "partial" | "used" | "revoked">("all");
  const [search, setSearch] = useState("");

  /* Manage-users & limits modal state */
  const [manageId, setManageId] = useState<string | null>(null);
  const [editMaxUses, setEditMaxUses] = useState<number>(1);
  const [editDeviceLimit, setEditDeviceLimit] = useState<number>(2);
  const [syncActiveDevices, setSyncActiveDevices] = useState(true);
  const [userQuery, setUserQuery] = useState("");
  const [userResults, setUserResults] = useState<UserLookup[]>([]);
  const [searchingUsers, setSearchingUsers] = useState(false);
  const [revokeSubOnRemove, setRevokeSubOnRemove] = useState(true);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  /* Delete modal state */
  const [deleteTarget, setDeleteTarget] = useState<AccessCodeRow | null>(null);
  const [revokeSubsOnDelete, setRevokeSubsOnDelete] = useState(true);

  const manageRow = useMemo(
    () => (manageId ? rows.find((r) => r.id === manageId) ?? null : null),
    [manageId, rows]
  );

  useEffect(() => {
    if (!manageRow) return;
    setEditMaxUses(manageRow.max_uses);
    const linkedPlan = manageRow.plan_id ? plans.find((p) => p.id === manageRow.plan_id) : null;
    setEditDeviceLimit(manageRow.device_limit ?? linkedPlan?.max_devices ?? 2);
  }, [manageRow, plans]);

  const counts = useMemo(() => {
    let unused = 0;
    let partial = 0;
    let used = 0;
    let revoked = 0;
    let redeemers = 0;
    for (const r of rows) {
      if (r.status === "revoked") revoked += 1;
      else if (r.status === "used" || r.used_count >= r.max_uses) used += 1;
      else if (r.used_count > 0 && r.used_count < r.max_uses) partial += 1;
      else unused += 1;
      redeemers += r.redeemers.length;
    }
    return { unused, partial, used, revoked, redeemers };
  }, [rows]);

  const visibleRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter((r) => {
      const isPartial =
        r.status === "unused" && r.used_count > 0 && r.used_count < r.max_uses;
      const isExhausted = r.status === "used" || (r.status === "unused" && r.used_count >= r.max_uses);
      if (filter === "unused" && !(r.status === "unused" && r.used_count === 0)) return false;
      if (filter === "partial" && !isPartial) return false;
      if (filter === "used" && !isExhausted) return false;
      if (filter === "revoked" && r.status !== "revoked") return false;
      if (!q) return true;
      if (r.code.toLowerCase().includes(q)) return true;
      if ((r.note ?? "").toLowerCase().includes(q)) return true;
      return r.redeemers.some(
        (u) =>
          (u.full_name ?? "").toLowerCase().includes(q) ||
          (u.email ?? "").toLowerCase().includes(q) ||
          (u.phone ?? "").toLowerCase().includes(q)
      );
    });
  }, [rows, filter, search]);

  /* Debounced user lookup when Manage Users modal is open */
  useEffect(() => {
    if (!manageId) {
      setUserResults([]);
      return;
    }
    const q = userQuery.trim();
    if (q.length < 2) {
      setUserResults([]);
      return;
    }
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setSearchingUsers(true);
      try {
        const res = await fetch(
          `/api/foisal/codes?searchUsers=${encodeURIComponent(q)}`,
          { signal: controller.signal }
        );
        const json = (await res.json()) as { ok?: boolean; data?: UserLookup[] };
        if (res.ok && json.ok && Array.isArray(json.data)) {
          setUserResults(json.data);
        }
      } catch {
        /* aborted or offline */
      } finally {
        setSearchingUsers(false);
      }
    }, 250);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [manageId, userQuery]);

  const patchRowState = (updated: AccessCodeRow) => {
    setRows((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
  };

  const generate = async () => {
    const cleanCount = Math.floor(Number(count));
    if (!Number.isFinite(cleanCount) || cleanCount < 1 || cleanCount > 200) {
      errorToast("সঠিক সংখ্যা দিন", "একবারে ১ থেকে ২০০টি কোড তৈরি করা যাবে।");
      return;
    }
    const cleanValidDays = Math.floor(Number(validDays));
    if (!Number.isFinite(cleanValidDays) || cleanValidDays < 1 || cleanValidDays > 730) {
      errorToast("সঠিক মেয়াদ দিন", "অব্যবহৃত কোডের মেয়াদ ১ থেকে ৭৩০ দিন হতে হবে।");
      return;
    }

    const cleanValue = Math.floor(Number(durationValue));
    const maxForUnit = ACCESS_DURATION_MAX[durationUnit];
    if (useCustomDuration && (!Number.isFinite(cleanValue) || cleanValue < 1 || cleanValue > maxForUnit)) {
      errorToast(
        "সঠিক অ্যাক্সেস লিমিট দিন",
        `${ACCESS_DURATION_UNIT_LABELS[durationUnit].bn}-এর জন্য ১ থেকে ${maxForUnit} পর্যন্ত সংখ্যা দিন।`
      );
      return;
    }

    const cleanMaxUses = Math.floor(Number(maxUses));
    if (!Number.isFinite(cleanMaxUses) || cleanMaxUses < 1 || cleanMaxUses > ACCESS_CODE_MAX_USES_LIMIT) {
      errorToast(
        "সঠিক ইউজার সীমা দিন",
        `একটি কোড ১ থেকে ${ACCESS_CODE_MAX_USES_LIMIT} জন ইউজার ব্যবহার করতে পারবেন।`
      );
      return;
    }
    const cleanDeviceLimit = Math.floor(Number(deviceLimit));
    if (
      !Number.isFinite(cleanDeviceLimit) ||
      cleanDeviceLimit < 1 ||
      cleanDeviceLimit > ACCESS_CODE_MAX_DEVICES_LIMIT
    ) {
      errorToast(
        "সঠিক ডিভাইস সীমা দিন",
        `প্রতি ইউজার ১ থেকে ${ACCESS_CODE_MAX_DEVICES_LIMIT}টি মোবাইল/ডিভাইস অনুমোদিত।`
      );
      return;
    }

    setLoading(true);
    try {
      const payload: {
        count: number;
        planId?: string;
        validDays: number;
        maxUses: number;
        deviceLimit: number;
        accessDuration?: { value: number; unit: AccessDurationUnit };
      } = useCustomDuration
        ? {
            count: cleanCount,
            validDays: cleanValidDays,
            maxUses: cleanMaxUses,
            deviceLimit: cleanDeviceLimit,
            accessDuration: { value: cleanValue, unit: durationUnit },
          }
        : {
            count: cleanCount,
            planId: planId || undefined,
            validDays: cleanValidDays,
            maxUses: cleanMaxUses,
            deviceLimit: cleanDeviceLimit,
          };

      const res = await fetch("/api/premium/codes", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json();

      if (!res.ok || !json?.ok) {
        errorToast("কোড তৈরি হয়নি", json?.message);
        return;
      }

      const codes: string[] = json.data.codes ?? [];
      const createdRows: AccessCodeRow[] = json.data.rows ?? [];
      setFresh(codes);
      if (createdRows.length > 0) {
        setRows((prev) => [...createdRows, ...prev]);
      } else {
        router.refresh();
      }
      success(`${codes.length}টি কোড তৈরি হয়েছে`);
    } catch {
      errorToast("নেটওয়ার্ক সমস্যা");
    } finally {
      setLoading(false);
    }
  };

  const addUserToCode = async (codeId: string, user: UserLookup) => {
    setBusyKey(`add:${user.id}`);
    try {
      const res = await fetch("/api/foisal/codes", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ codeId, userId: user.id }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        message?: string;
        data?: { row?: AccessCodeRow };
      };
      if (!res.ok || !json.ok || !json.data?.row) {
        errorToast("ইউজার যোগ করা যায়নি", json.message);
        return;
      }
      patchRowState(json.data.row);
      success("ইউজার যুক্ত হয়েছে", displayUser(user));
      router.refresh();
    } catch {
      errorToast("নেটওয়ার্ক সমস্যা");
    } finally {
      setBusyKey(null);
    }
  };

  const removeUserFromCode = async (codeId: string, userId: string, label: string) => {
    setBusyKey(`rm:${userId}`);
    try {
      const res = await fetch("/api/foisal/codes", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          action: "remove_user",
          codeId,
          userId,
          revokeSubscription: revokeSubOnRemove,
        }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        message?: string;
        data?: { row?: AccessCodeRow };
      };
      if (!res.ok || !json.ok || !json.data?.row) {
        errorToast("ইউজার সরানো যায়নি", json.message);
        return;
      }
      patchRowState(json.data.row);
      success("ইউজার সরানো হয়েছে", label);
      router.refresh();
    } catch {
      errorToast("নেটওয়ার্ক সমস্যা");
    } finally {
      setBusyKey(null);
    }
  };

  const toggleCodeStatus = async (row: AccessCodeRow, nextStatus: "unused" | "revoked") => {
    setBusyKey(`status:${row.id}`);
    try {
      const res = await fetch("/api/foisal/codes", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "set_status", codeId: row.id, status: nextStatus }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        message?: string;
        data?: { row?: AccessCodeRow };
      };
      if (!res.ok || !json.ok || !json.data?.row) {
        errorToast("অবস্থা পরিবর্তন হয়নি", json.message);
        return;
      }
      patchRowState(json.data.row);
      success(nextStatus === "revoked" ? "কোড বাতিল করা হয়েছে" : "কোড সক্রিয় করা হয়েছে");
      router.refresh();
    } catch {
      errorToast("নেটওয়ার্ক সমস্যা");
    } finally {
      setBusyKey(null);
    }
  };

  const saveCodeLimits = async (row: AccessCodeRow) => {
    const cleanMaxUses = Math.floor(Number(editMaxUses));
    const cleanDeviceLimit = Math.floor(Number(editDeviceLimit));
    if (!Number.isFinite(cleanMaxUses) || cleanMaxUses < 1 || cleanMaxUses > ACCESS_CODE_MAX_USES_LIMIT) {
      errorToast(
        "সঠিক ইউজার সীমা দিন",
        `১ থেকে ${ACCESS_CODE_MAX_USES_LIMIT} পর্যন্ত সংখ্যা দিন।`
      );
      return;
    }
    if (
      !Number.isFinite(cleanDeviceLimit) ||
      cleanDeviceLimit < 1 ||
      cleanDeviceLimit > ACCESS_CODE_MAX_DEVICES_LIMIT
    ) {
      errorToast(
        "সঠিক ডিভাইস সীমা দিন",
        `১ থেকে ${ACCESS_CODE_MAX_DEVICES_LIMIT} পর্যন্ত সংখ্যা দিন।`
      );
      return;
    }
    setBusyKey(`limits:${row.id}`);
    try {
      const res = await fetch("/api/foisal/codes", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          action: "update_limits",
          codeId: row.id,
          maxUses: cleanMaxUses,
          deviceLimit: cleanDeviceLimit,
          syncActiveDevices,
        }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        message?: string;
        data?: { row?: AccessCodeRow; syncedSubscriptions?: number };
      };
      if (!res.ok || !json.ok || !json.data?.row) {
        errorToast("সীমা আপডেট হয়নি", json.message);
        return;
      }
      patchRowState(json.data.row);
      const synced = json.data.syncedSubscriptions ?? 0;
      success(
        "ব্যবহার ও ডিভাইস সীমা আপডেট হয়েছে",
        synced > 0
          ? `${cleanMaxUses} জন ইউজার · ${cleanDeviceLimit} ডিভাইস (${synced}টি সক্রিয় সাবস্ক্রিপশন আপডেট হয়েছে)`
          : `${cleanMaxUses} জন ইউজার · ${cleanDeviceLimit} ডিভাইস`
      );
      router.refresh();
    } catch {
      errorToast("নেটওয়ার্ক সমস্যা");
    } finally {
      setBusyKey(null);
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    setBusyKey(`del:${deleteTarget.id}`);
    try {
      const params = new URLSearchParams({
        id: deleteTarget.id,
        revokeSubscriptions: revokeSubsOnDelete ? "1" : "0",
      });
      const res = await fetch(`/api/foisal/codes?${params.toString()}`, { method: "DELETE" });
      const json = (await res.json()) as { ok?: boolean; message?: string };
      if (!res.ok || !json.ok) {
        errorToast("কোড মুছে ফেলা যায়নি", json.message);
        return;
      }
      setRows((prev) => prev.filter((r) => r.id !== deleteTarget.id));
      if (manageId === deleteTarget.id) setManageId(null);
      setDeleteTarget(null);
      success("অ্যাক্সেস কোড মুছে ফেলা হয়েছে");
      router.refresh();
    } catch {
      errorToast("নেটওয়ার্ক সমস্যা");
    } finally {
      setBusyKey(null);
    }
  };

  const copySingle = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      success("কোড কপি হয়েছে", code);
    } catch {
      errorToast("কপি করা যায়নি");
    }
  };

  const copyAll = async () => {
    const list = (
      fresh.length ? fresh : rows.filter((r) => r.status === "unused").map((r) => r.code)
    ).join("\n");
    try {
      await navigator.clipboard.writeText(list);
      success("কোড কপি হয়েছে", `${list ? list.split("\n").length : 0}টি কোড`);
    } catch {
      errorToast("কপি করা যায়নি");
    }
  };

  const csv = () => {
    const customLabel = useCustomDuration
      ? formatAccessDurationEn({ value: Math.max(1, Math.floor(Number(durationValue) || 1)), unit: durationUnit })
      : "plan_default";
    const data = fresh.length
      ? fresh.map(
          (c) =>
            `"${c}","unused","0","${Math.max(1, Math.floor(Number(maxUses) || 1))}","${Math.max(1, Math.floor(Number(deviceLimit) || 2))}","${customLabel}","","",""`
        )
      : rows.map((r) => {
          const dur = parseAccessDuration(r.meta);
          const limitLabel = dur ? formatAccessDurationEn(dur) : "plan_default";
          const users = r.redeemers
            .map((u) => `${displayUser(u)}${u.phone ? ` (${u.phone})` : u.email ? ` (${u.email})` : ""}`)
            .join("; ")
            .replace(/"/g, '""');
          return `"${r.code}","${r.status}","${r.used_count}","${r.max_uses}","${r.device_limit ?? ""}","${limitLabel}","${r.expires_at ?? ""}","${r.used_at ?? ""}","${users}"`;
        });
    const blob = new Blob(
      [`code,status,used_count,max_uses,device_limit,access_limit,expires_at,used_at,redeemers\n${data.join("\n")}`],
      { type: "text/csv" }
    );
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `access-codes-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-bold text-sand-100">
          <BiText bn="অ্যাক্সেস কোড" en="Access Codes" />
        </h1>
        <p className="text-[12px] text-sand-100/65">
          <BiText
            bn={`${counts.unused}টি অব্যবহৃত · ${counts.partial}টি আংশিক ব্যবহৃত · ${counts.used}টি পূর্ণ · ${counts.revoked}টি বাতিল · মোট ${counts.redeemers} জন রিডিম করেছেন`}
            en={`${counts.unused} unused · ${counts.partial} partial · ${counts.used} exhausted · ${counts.revoked} revoked · ${counts.redeemers} redeemed users`}
          />
        </p>
      </div>

      {!dbReady && (
        <p className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[11.5px] text-amber-800">
          <BiText bn="ডেটাবেস সংযুক্ত নেই।" en="Database is not connected." />
        </p>
      )}

      {/* generator */}
      <div className="card space-y-3.5 p-4">
        <div>
          <p className="flex items-center gap-1.5 text-[13.5px] font-semibold text-neu-ink">
            <Ticket className="h-4 w-4 text-leaf-700" />{" "}
            <BiText bn="নতুন ব্যাচ তৈরি করুন" en="Generate New Batch" />
          </p>
          <p className="mt-0.5 text-[11px] text-sand-100/60">
            <BiText
              bn="প্ল্যান বেছে নিন অথবা নিজের মতো মিনিট, ঘণ্টা, দিন বা মাসের অ্যাক্সেস ঠিক করুন।"
              en="Pick either a preset plan or set a custom duration in minutes, hours, days, or months."
            />
          </p>
        </div>

        {/* Step 1: batch size & unused-code validity */}
        <div className="grid grid-cols-2 gap-2.5">
          <div>
            <label className="label text-[11px]">
              <BiText bn="কোডের সংখ্যা" en="Quantity" />
            </label>
            <input
              type="number"
              inputMode="numeric"
              min={1}
              max={200}
              value={count > 0 ? count : ""}
              onChange={(e) => {
                const raw = e.target.value;
                setCount(raw === "" ? 0 : Math.floor(Number(raw)));
              }}
              className="input py-2 text-[12.5px]"
              placeholder="20"
            />
          </div>
          <div>
            <label className="label text-[11px]">
              <BiText bn="কোডের মেয়াদ (দিন)" en="Code validity (days)" />
            </label>
            <input
              type="number"
              inputMode="numeric"
              min={1}
              max={730}
              value={validDays > 0 ? validDays : ""}
              onChange={(e) => {
                const raw = e.target.value;
                setValidDays(raw === "" ? 0 : Math.floor(Number(raw)));
              }}
              className="input py-2 text-[12.5px]"
              placeholder="180"
            />
          </div>
        </div>

        {/* Step 2: ONE unified access mode — zero conflict between plan and custom time */}
        <div className="space-y-3 rounded-2xl border border-neu-line/75 bg-neu-sunken/45 p-3">
          <div className="grid grid-cols-2 gap-1 rounded-xl border border-neu-line/70 bg-white/75 p-1">
            <button
              type="button"
              onClick={() => {
                setUseCustomDuration(false);
                if (!planId && plans[0]?.id) setPlanId(plans[0].id);
              }}
              className={`rounded-lg px-3 py-2 text-[12px] font-semibold transition ${
                !useCustomDuration
                  ? "bg-leaf-600 text-white shadow-sm"
                  : "text-sand-100/75 hover:bg-black/[0.03]"
              }`}
            >
              <BiText bn="প্ল্যান অনুযায়ী" en="Use Plan" />
            </button>
            <button
              type="button"
              onClick={() => setUseCustomDuration(true)}
              className={`inline-flex items-center justify-center gap-1 rounded-lg px-3 py-2 text-[12px] font-semibold transition ${
                useCustomDuration
                  ? "bg-leaf-600 text-white shadow-sm"
                  : "text-sand-100/75 hover:bg-black/[0.03]"
              }`}
            >
              <Clock className="h-3.5 w-3.5" aria-hidden />
              <BiText bn="কাস্টম সময়" en="Custom Time" />
            </button>
          </div>

          {!useCustomDuration ? (
            <div className="space-y-1.5">
              <label className="label text-[11px]">
                <BiText bn="প্ল্যান নির্বাচন করুন" en="Select Plan" />
              </label>
              {plans.length > 0 ? (
                <select
                  value={planId}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    setPlanId(nextId);
                    const picked = plans.find((p) => p.id === nextId);
                    if (picked) {
                      const nextDevices = Math.max(1, picked.max_devices || 2);
                      setMaxUses(nextDevices);
                      setDeviceLimit(nextDevices);
                    }
                  }}
                  className="input py-2 text-[12.5px]"
                >
                  {plans.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.label}
                    </option>
                  ))}
                </select>
              ) : (
                <p className="rounded-xl border border-dashed border-neu-line bg-white/60 px-3 py-2 text-[11.5px] text-sand-100/65">
                  <BiText
                    bn="কোনো প্ল্যান তৈরি নেই — ডিফল্ট ৩০ দিন অ্যাক্সেস হবে। চাইলে 'কাস্টম সময়' বেছে নিন।"
                    en="No plans found — defaults to 30 days. Switch to 'Custom Time' to customize."
                  />
                </p>
              )}
            </div>
          ) : (
            <div className="space-y-2.5">
              <div className="grid grid-cols-[1fr_1.2fr] gap-2 sm:max-w-sm">
                <div>
                  <label className="label text-[11px]">
                    <BiText bn="সময় (সংখ্যা)" en="Duration" />
                  </label>
                  <input
                    type="number"
                    inputMode="numeric"
                    min={1}
                    max={ACCESS_DURATION_MAX[durationUnit]}
                    step={1}
                    value={durationValue > 0 ? durationValue : ""}
                    onChange={(e) => {
                      const raw = e.target.value;
                      setDurationValue(raw === "" ? 0 : Math.floor(Number(raw)));
                    }}
                    className="input py-2 text-[12.5px]"
                    placeholder="1, 2, 3..."
                  />
                </div>
                <div>
                  <label className="label text-[11px]">
                    <BiText bn="একক" en="Unit" />
                  </label>
                  <select
                    value={durationUnit}
                    onChange={(e) => {
                      const nextUnit = e.target.value as AccessDurationUnit;
                      setDurationUnit(nextUnit);
                      const maxVal = ACCESS_DURATION_MAX[nextUnit];
                      if (durationValue > maxVal) setDurationValue(maxVal);
                      if (durationValue < 1) setDurationValue(1);
                    }}
                    className="input py-2 text-[12.5px]"
                  >
                    {ACCESS_DURATION_UNITS.map((unit) => (
                      <option key={unit} value={unit}>
                        {ACCESS_DURATION_UNIT_LABELS[unit].bn} ({ACCESS_DURATION_UNIT_LABELS[unit].en})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {ACCESS_DURATION_PRESETS.map((preset) => {
                  const active = durationValue === preset.value && durationUnit === preset.unit;
                  return (
                    <button
                      key={`${preset.value}-${preset.unit}`}
                      type="button"
                      onClick={() => {
                        setDurationValue(preset.value);
                        setDurationUnit(preset.unit);
                      }}
                      className={`rounded-full border px-2.5 py-1 text-[10.5px] font-semibold transition ${
                        active
                          ? "border-leaf-600 bg-leaf-600/15 text-leaf-800"
                          : "border-neu-line/70 bg-white/80 text-sand-100/75 hover:border-leaf-600/50"
                      }`}
                    >
                      <BiText
                        bn={formatAccessDurationBn(preset)}
                        en={formatAccessDurationEn(preset)}
                      />
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Multi-user & mobile/device limit controls */}
          <div className="grid gap-2.5 rounded-xl border border-neu-line/70 bg-white/75 p-3 sm:grid-cols-2">
            <div>
              <label className="label text-[11px]">
                <BiText
                  bn="একটি কোড কতজন ইউজার ব্যবহার করতে পারবে"
                  en="Max users per code"
                />
              </label>
              <input
                type="number"
                inputMode="numeric"
                min={1}
                max={ACCESS_CODE_MAX_USES_LIMIT}
                step={1}
                value={maxUses > 0 ? maxUses : ""}
                onChange={(e) => {
                  const raw = e.target.value;
                  setMaxUses(raw === "" ? 0 : Math.floor(Number(raw)));
                }}
                className="input py-2 text-[12.5px]"
                placeholder="2"
              />
              <p className="mt-1 text-[10.5px] text-sand-100/55">
                <BiText
                  bn="যেমন ২ দিলে ২টি আলাদা অ্যাকাউন্ট থেকে একই কোড অ্যাক্টিভেট করা যাবে।"
                  en="e.g. 2 allows 2 separate user accounts to redeem the same code."
                />
              </p>
            </div>
            <div>
              <label className="label text-[11px]">
                <BiText
                  bn="প্রতি ইউজার মোবাইল / ডিভাইস সীমা"
                  en="Max devices per user"
                />
              </label>
              <input
                type="number"
                inputMode="numeric"
                min={1}
                max={ACCESS_CODE_MAX_DEVICES_LIMIT}
                step={1}
                value={deviceLimit > 0 ? deviceLimit : ""}
                onChange={(e) => {
                  const raw = e.target.value;
                  setDeviceLimit(raw === "" ? 0 : Math.floor(Number(raw)));
                }}
                className="input py-2 text-[12.5px]"
                placeholder="2"
              />
              <p className="mt-1 text-[10.5px] text-sand-100/55">
                <BiText
                  bn="একজন ইউজার একসাথে কয়টি মোবাইল বা ব্রাউজারে লাইভ দেখতে পারবেন।"
                  en="Simultaneous phones or browsers allowed per redeemed subscription."
                />
              </p>
            </div>
          </div>

          {/* Clear live summary separating access limit, usage/device caps, and unused-code expiry */}
          <div className="grid gap-1.5 rounded-xl border border-leaf-600/20 bg-white/75 px-3 py-2 text-[11px] sm:grid-cols-3">
            <div className="flex items-center justify-between gap-2 sm:flex-col sm:items-start sm:gap-0.5">
              <span className="text-sand-100/60">
                <BiText bn="রিডিম করলে পাবেন" en="Access on redeem" />
              </span>
              <span className="font-bold text-leaf-800">
                {useCustomDuration ? (
                  durationValue >= 1 ? (
                    <BiText
                      bn={`${formatAccessDurationBn({ value: Math.floor(durationValue), unit: durationUnit })} (ফুল অ্যাক্সেস)`}
                      en={`${formatAccessDurationEn({ value: Math.floor(durationValue), unit: durationUnit })} (Full)`}
                    />
                  ) : (
                    "—"
                  )
                ) : (
                  plans.find((p) => p.id === planId)?.label ?? (
                    <BiText bn="৩০ দিন (ডিফল্ট)" en="30 days (default)" />
                  )
                )}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2 border-t border-neu-line/50 pt-1.5 sm:flex-col sm:items-start sm:gap-0.5 sm:border-l sm:border-t-0 sm:pl-3 sm:pt-0">
              <span className="text-sand-100/60">
                <BiText bn="ব্যবহার ও ডিভাইস সীমা" en="User & device limit" />
              </span>
              <span className="font-bold text-leaf-800">
                <BiText
                  bn={`${maxUses >= 1 ? maxUses : "—"} জন · ${deviceLimit >= 1 ? deviceLimit : "—"} ডিভাইস`}
                  en={`${maxUses >= 1 ? maxUses : "—"} user(s) · ${deviceLimit >= 1 ? deviceLimit : "—"} device(s)`}
                />
              </span>
            </div>
            <div className="flex items-center justify-between gap-2 border-t border-neu-line/50 pt-1.5 sm:flex-col sm:items-start sm:gap-0.5 sm:border-l sm:border-t-0 sm:pl-3 sm:pt-0">
              <span className="text-sand-100/60">
                <BiText bn="অব্যবহৃত কোডের মেয়াদ" en="Unused code valid" />
              </span>
              <span className="font-bold text-neu-ink">
                <BiText
                  bn={validDays >= 1 ? `${validDays} দিন পর্যন্ত` : "—"}
                  en={validDays >= 1 ? `${validDays} days` : "—"}
                />
              </span>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 pt-0.5">
          <button
            type="button"
            onClick={generate}
            disabled={loading || !dbReady}
            className="btn-primary btn-sm flex-1 sm:flex-none"
          >
            {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
            {loading ? (
              <BiText bn="তৈরি হচ্ছে…" en="Generating…" />
            ) : (
              <BiText bn="কোড তৈরি করুন" en="Generate Codes" />
            )}
          </button>
          <button type="button" onClick={copyAll} className="btn-ghost btn-sm">
            <Copy className="h-3.5 w-3.5" /> <BiText bn="কপি" en="Copy" />
          </button>
          <button type="button" onClick={csv} className="btn-ghost btn-sm">
            <Download className="h-3.5 w-3.5" /> CSV
          </button>
        </div>

        {fresh.length > 0 && (
          <div className="rounded-lg border border-leaf-600/25 bg-leaf-600/10 p-3">
            <p className="mb-1.5 text-[11px] font-semibold text-leaf-800">
              <BiText bn={`সদ্য তৈরি (${fresh.length}টি)`} en={`Just generated (${fresh.length})`} />
            </p>
            <div className="grid grid-cols-2 gap-1 font-mono text-[11px] text-sand-100 sm:grid-cols-3">
              {fresh.map((c) => (
                <span key={c}>{c}</span>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* filters + search */}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap gap-1.5">
          {(["all", "unused", "partial", "used", "revoked"] as const).map((key) => (
            <button
              key={key}
              type="button"
              onClick={() => setFilter(key)}
              className={`rounded-full px-3 py-1.5 text-[11.5px] font-semibold transition ${
                filter === key
                  ? "bg-leaf-600 text-white"
                  : "border border-neu-line/70 bg-white/60 text-sand-100/75 hover:bg-white"
              }`}
            >
              {key === "all" ? (
                <BiText bn={`সব (${rows.length})`} en={`All (${rows.length})`} />
              ) : key === "unused" ? (
                <BiText bn={`অব্যবহৃত (${counts.unused})`} en={`Unused (${counts.unused})`} />
              ) : key === "partial" ? (
                <BiText bn={`আংশিক (${counts.partial})`} en={`Partial (${counts.partial})`} />
              ) : key === "used" ? (
                <BiText bn={`পূর্ণ (${counts.used})`} en={`Exhausted (${counts.used})`} />
              ) : (
                <BiText bn={`বাতিল (${counts.revoked})`} en={`Revoked (${counts.revoked})`} />
              )}
            </button>
          ))}
        </div>
        <div className="relative w-full sm:w-64">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-sand-100/45" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="কোড, নাম, ফোন বা ইমেইল খুঁজুন…"
            className="input w-full py-1.5 pl-8 text-[12px]"
          />
        </div>
      </div>

      {/* table */}
      <div className="card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-[12px]">
            <thead className="bg-black/[0.03] text-[10.5px] uppercase tracking-wider text-sand-100/65">
              <tr>
                <th className="px-3 py-2.5 font-semibold">
                  <BiText bn="কোড" en="Code" />
                </th>
                <th className="px-3 py-2.5 font-semibold">
                  <BiText bn="স্টেটাস" en="Status" />
                </th>
                <th className="px-3 py-2.5 font-semibold">
                  <BiText bn="রিডিম করেছেন" en="Redeemed By" />
                </th>
                <th className="px-3 py-2.5 font-semibold">
                  <BiText bn="মেয়াদ" en="Expires" />
                </th>
                <th className="px-3 py-2.5 text-right font-semibold">
                  <BiText bn="অ্যাকশন" en="Actions" />
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-neu-line/50">
              {visibleRows.slice(0, 200).map((r) => {
                const statusInfo = STATUS_META[r.status] ?? {
                  bn: r.status,
                  en: r.status,
                  cls: "bg-black/10 text-sand-100/70",
                };
                const customDuration = parseAccessDuration(r.meta);
                return (
                  <tr key={r.id} className="hover:bg-black/[0.015]">
                    <td className="px-3 py-2.5 align-top">
                      <div className="flex items-center gap-1.5">
                        <span className="whitespace-nowrap font-mono text-[11.5px] font-semibold text-sand-100">
                          {r.code}
                        </span>
                        <button
                          type="button"
                          onClick={() => copySingle(r.code)}
                          className="rounded p-1 text-sand-100/50 transition hover:bg-black/5 hover:text-sand-100"
                          title="কপি করুন"
                          aria-label={`Copy ${r.code}`}
                        >
                          <Copy className="h-3 w-3" />
                        </button>
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-1.5">
                        {r.note ? (
                          <span className="text-[10px] text-sand-100/50">{r.note}</span>
                        ) : null}
                        {customDuration ? (
                          <span className="inline-flex items-center gap-0.5 whitespace-nowrap rounded-full bg-leaf-600/15 px-1.5 py-0.5 text-[10px] font-semibold text-leaf-800">
                            <Clock className="h-2.5 w-2.5" aria-hidden />
                            <BiText
                              bn={formatAccessDurationBn(customDuration)}
                              en={formatAccessDurationEn(customDuration)}
                            />
                          </span>
                        ) : null}
                      </div>
                    </td>

                    <td className="px-3 py-2.5 align-top">
                      <div className="flex flex-col items-start gap-1">
                        {r.status === "unused" && r.used_count > 0 && r.used_count < r.max_uses ? (
                          <span className="inline-block whitespace-nowrap rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-800">
                            <BiText
                              bn={`আংশিক (${r.used_count}/${r.max_uses})`}
                              en={`Partial (${r.used_count}/${r.max_uses})`}
                            />
                          </span>
                        ) : (
                          <span
                            className={`inline-block whitespace-nowrap rounded-full px-2 py-0.5 text-[10px] font-semibold ${statusInfo.cls}`}
                          >
                            <BiText
                              bn={
                                r.max_uses > 1
                                  ? `${statusInfo.bn} (${r.used_count}/${r.max_uses})`
                                  : statusInfo.bn
                              }
                              en={
                                r.max_uses > 1
                                  ? `${statusInfo.en} (${r.used_count}/${r.max_uses})`
                                  : statusInfo.en
                              }
                            />
                          </span>
                        )}
                        <span className="whitespace-nowrap text-[10px] text-sand-100/55">
                          <BiText
                            bn={`${r.device_limit ?? plans.find((p) => p.id === r.plan_id)?.max_devices ?? 2} ডিভাইস/ইউজার`}
                            en={`${r.device_limit ?? plans.find((p) => p.id === r.plan_id)?.max_devices ?? 2} dev/user`}
                          />
                        </span>
                      </div>
                    </td>

                    <td className="px-3 py-2.5 align-top">
                      {r.redeemers.length === 0 ? (
                        <span className="text-[11px] text-sand-100/45">—</span>
                      ) : (
                        <div className="flex flex-wrap gap-1">
                          {r.redeemers.slice(0, 2).map((u) => (
                            <span
                              key={u.user_id}
                              className="inline-flex items-center gap-1 rounded-full border border-neu-line/70 bg-white/75 px-2 py-0.5 text-[10.5px] font-medium text-sand-100"
                              title={u.email ?? u.phone ?? u.user_id}
                            >
                              <span className="max-w-[140px] truncate">{displayUser(u)}</span>
                            </span>
                          ))}
                          {r.redeemers.length > 2 ? (
                            <span className="rounded-full bg-leaf-600/15 px-2 py-0.5 text-[10px] font-semibold text-leaf-800">
                              +{r.redeemers.length - 2}
                            </span>
                          ) : null}
                        </div>
                      )}
                    </td>

                    <td className="px-3 py-2.5 align-top text-[11px] text-sand-100/70">
                      {r.expires_at ? new Date(r.expires_at).toLocaleDateString("bn-BD") : "—"}
                    </td>

                    <td className="px-3 py-2.5 text-right align-top">
                      <div className="inline-flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setManageId(r.id);
                            setUserQuery("");
                            setUserResults([]);
                          }}
                          className="inline-flex items-center gap-1 rounded-lg border border-neu-line/80 bg-white/75 px-2.5 py-1.5 text-[11px] font-semibold text-sand-100 transition hover:border-leaf-600/50 hover:text-leaf-800"
                        >
                          <Users className="h-3.5 w-3.5" />
                          <BiText
                            bn={`ব্যবহারকারী (${r.redeemers.length}/${r.max_uses})`}
                            en={`Users (${r.redeemers.length}/${r.max_uses})`}
                          />
                        </button>
                        {canDelete ? (
                          <button
                            type="button"
                            onClick={() => {
                              setDeleteTarget(r);
                              setRevokeSubsOnDelete(true);
                            }}
                            className="inline-flex items-center justify-center rounded-lg border border-red-500/25 bg-red-500/10 p-1.5 text-red-700 transition hover:bg-red-500 hover:text-white"
                            title="কোড মুছুন"
                            aria-label={`Delete ${r.code}`}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() =>
                              openRequestModal({
                                requestType: "delete",
                                entity: "access_codes",
                                entityId: r.id,
                                entityLabel: r.code,
                              })
                            }
                            className="inline-flex items-center justify-center rounded-lg border border-amber-500/25 bg-amber-500/10 p-1.5 text-amber-700 transition hover:bg-amber-500/20"
                            title="ডিলিট অনুরোধ পাঠান"
                            aria-label={`Request delete ${r.code}`}
                          >
                            <Send className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
              {visibleRows.length === 0 && (
                <tr>
                  <td colSpan={5} className="px-3 py-8 text-center text-[12px] text-sand-100/60">
                    <BiText bn="কোনো অ্যাক্সেস কোড পাওয়া যায়নি" en="No access codes found" />
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Manage Users Modal */}
      {manageRow ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-[2px]"
          onClick={() => setManageId(null)}
        >
          <div
            className="max-h-[88vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-neu-line bg-neu-surface p-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3 border-b border-neu-line/60 pb-3">
              <div>
                <h2 className="text-[15px] font-bold text-sand-100">
                  <BiText bn="কোড ব্যবহারকারী পরিচালনা" en="Manage Code Users" />
                </h2>
                <p className="mt-0.5 flex flex-wrap items-center gap-2 font-mono text-[12px] font-semibold text-leaf-800">
                  <span>{manageRow.code}</span>
                  {(() => {
                    const dur = parseAccessDuration(manageRow.meta);
                    return dur ? (
                      <span className="inline-flex items-center gap-0.5 rounded-full bg-leaf-600/15 px-2 py-0.5 font-sans text-[10px] font-semibold text-leaf-800">
                        <Clock className="h-2.5 w-2.5" aria-hidden />
                        <BiText
                          bn={formatAccessDurationBn(dur)}
                          en={formatAccessDurationEn(dur)}
                        />
                      </span>
                    ) : null;
                  })()}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setManageId(null)}
                className="rounded-lg p-1.5 text-sand-100/60 transition hover:bg-black/5 hover:text-sand-100"
                aria-label="Close"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Code status toggle */}
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-black/[0.03] px-3 py-2 text-[11.5px]">
              <span className="text-sand-100/75">
                <BiText bn="কোডের অবস্থা:" en="Code status:" />{" "}
                <strong className="text-sand-100">
                  {STATUS_META[manageRow.status]?.bn ?? manageRow.status}
                </strong>
              </span>
              {manageRow.status === "revoked" ? (
                <button
                  type="button"
                  disabled={busyKey === `status:${manageRow.id}`}
                  onClick={() => toggleCodeStatus(manageRow, "unused")}
                  className="inline-flex items-center gap-1 rounded-lg bg-leaf-600/15 px-2.5 py-1 text-[11px] font-semibold text-leaf-800 transition hover:bg-leaf-600 hover:text-white disabled:opacity-50"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  <BiText bn="আবার সক্রিয় করুন" en="Reactivate" />
                </button>
              ) : (
                <button
                  type="button"
                  disabled={busyKey === `status:${manageRow.id}`}
                  onClick={() => toggleCodeStatus(manageRow, "revoked")}
                  className="inline-flex items-center gap-1 rounded-lg bg-amber-500/15 px-2.5 py-1 text-[11px] font-semibold text-amber-800 transition hover:bg-amber-600 hover:text-white disabled:opacity-50"
                >
                  <Ban className="h-3.5 w-3.5" />
                  <BiText bn="কোড বাতিল করুন" en="Revoke Code" />
                </button>
              )}
            </div>

            {/* Editable usage & device limits for this code */}
            <div className="mt-3 space-y-2 rounded-xl border border-leaf-600/25 bg-leaf-600/5 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-[12px] font-semibold text-sand-100">
                  <BiText bn="ব্যবহার ও ডিভাইস সীমা" en="Usage & Device Limits" />
                </p>
                <span className="rounded-full bg-white/80 px-2 py-0.5 text-[10.5px] font-semibold text-leaf-800">
                  <BiText
                    bn={`ব্যবহৃত: ${manageRow.used_count}/${manageRow.max_uses} জন (বাকি ${manageRow.remaining_uses}টি)`}
                    en={`Used: ${manageRow.used_count}/${manageRow.max_uses} (${manageRow.remaining_uses} left)`}
                  />
                </span>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="label text-[10.5px]">
                    <BiText bn="সর্বোচ্চ ইউজার" en="Max users" />
                  </label>
                  <input
                    type="number"
                    inputMode="numeric"
                    min={1}
                    max={ACCESS_CODE_MAX_USES_LIMIT}
                    value={editMaxUses > 0 ? editMaxUses : ""}
                    onChange={(e) => {
                      const raw = e.target.value;
                      setEditMaxUses(raw === "" ? 0 : Math.floor(Number(raw)));
                    }}
                    className="input py-1.5 text-[12px]"
                  />
                </div>
                <div>
                  <label className="label text-[10.5px]">
                    <BiText bn="ডিভাইস/মোবাইল সীমা" en="Devices / user" />
                  </label>
                  <input
                    type="number"
                    inputMode="numeric"
                    min={1}
                    max={ACCESS_CODE_MAX_DEVICES_LIMIT}
                    value={editDeviceLimit > 0 ? editDeviceLimit : ""}
                    onChange={(e) => {
                      const raw = e.target.value;
                      setEditDeviceLimit(raw === "" ? 0 : Math.floor(Number(raw)));
                    }}
                    className="input py-1.5 text-[12px]"
                  />
                </div>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] text-sand-100/75">
                  <input
                    type="checkbox"
                    checked={syncActiveDevices}
                    onChange={(e) => setSyncActiveDevices(e.target.checked)}
                    className="rounded border-neu-line"
                  />
                  <BiText
                    bn="সক্রিয় সাবস্ক্রিপশনেও ডিভাইস সীমা আপডেট করুন"
                    en="Sync device limit to active subs"
                  />
                </label>
                <button
                  type="button"
                  disabled={busyKey === `limits:${manageRow.id}`}
                  onClick={() => saveCodeLimits(manageRow)}
                  className="btn-primary btn-sm"
                >
                  {busyKey === `limits:${manageRow.id}` ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : null}
                  <BiText bn="সীমা সেভ করুন" en="Save Limits" />
                </button>
              </div>
            </div>

            {/* Existing redeemers */}
            <div className="mt-4 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-[12.5px] font-semibold text-sand-100">
                  <BiText
                    bn={`যারা রিডিম করেছেন (${manageRow.redeemers.length}/${manageRow.max_uses})`}
                    en={`Redeemed Users (${manageRow.redeemers.length}/${manageRow.max_uses})`}
                  />
                </p>
                <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] text-sand-100/70">
                  <input
                    type="checkbox"
                    checked={revokeSubOnRemove}
                    onChange={(e) => setRevokeSubOnRemove(e.target.checked)}
                    className="rounded border-neu-line"
                  />
                  <BiText bn="রিমুভ করলে সাবস্ক্রিপশন বাতিল" en="Cancel subscription on remove" />
                </label>
              </div>

              {manageRow.redeemers.length === 0 ? (
                <p className="rounded-xl border border-dashed border-neu-line px-3 py-4 text-center text-[11.5px] text-sand-100/55">
                  <BiText
                    bn="এখনো কেউ এই কোড রিডিম করেনি"
                    en="No one has redeemed this code yet"
                  />
                </p>
              ) : (
                <ul className="space-y-1.5">
                  {manageRow.redeemers.map((u) => (
                    <li
                      key={u.user_id}
                      className="flex items-center justify-between gap-2 rounded-xl border border-neu-line/70 bg-white/75 px-3 py-2"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-[12.5px] font-semibold text-sand-100">
                          {displayUser(u)}
                          <span className="ml-1.5 rounded-full bg-black/[0.06] px-1.5 py-0.5 text-[9.5px] font-medium text-sand-100/70">
                            {u.source === "admin" ? "অ্যাডমিন" : "রিডিম"}
                          </span>
                        </p>
                        <p className="truncate text-[10.5px] text-sand-100/60">
                          {[u.phone, u.email].filter(Boolean).join(" · ") || u.user_id}
                          {u.redeemed_at
                            ? ` · ${new Date(u.redeemed_at).toLocaleDateString("bn-BD")}`
                            : ""}
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={busyKey === `rm:${u.user_id}`}
                        onClick={() => removeUserFromCode(manageRow.id, u.user_id, displayUser(u))}
                        className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-red-500/25 bg-red-500/10 px-2.5 py-1.5 text-[11px] font-semibold text-red-700 transition hover:bg-red-500 hover:text-white disabled:opacity-50"
                      >
                        {busyKey === `rm:${u.user_id}` ? (
                          <Loader2 className="h-3 w-3 animate-spin" />
                        ) : (
                          <UserMinus className="h-3 w-3" />
                        )}
                        <BiText bn="বাদ দিন" en="Remove" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {/* Add user search */}
            <div className="mt-5 space-y-2 border-t border-neu-line/60 pt-4">
              <p className="text-[12.5px] font-semibold text-sand-100">
                <BiText bn="নতুন ইউজার যোগ করুন" en="Add User to Code" />
              </p>
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-sand-100/45" />
                <input
                  type="search"
                  value={userQuery}
                  onChange={(e) => setUserQuery(e.target.value)}
                  placeholder="নাম, ফোন বা ইমেইল লিখে খুঁজুন (কমপক্ষে ২ অক্ষর)…"
                  className="input w-full py-2 pl-8 text-[12px]"
                />
              </div>

              {searchingUsers ? (
                <p className="flex items-center gap-1.5 py-2 text-[11.5px] text-sand-100/60">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  <BiText bn="খোঁজা হচ্ছে…" en="Searching…" />
                </p>
              ) : userQuery.trim().length >= 2 && userResults.length === 0 ? (
                <p className="py-2 text-[11.5px] text-sand-100/55">
                  <BiText bn="কোনো ইউজার পাওয়া যায়নি" en="No matching users found" />
                </p>
              ) : (
                <ul className="max-h-52 space-y-1.5 overflow-y-auto">
                  {userResults.map((u) => {
                    const alreadyAdded = manageRow.redeemers.some((r) => r.user_id === u.id);
                    return (
                      <li
                        key={u.id}
                        className="flex items-center justify-between gap-2 rounded-xl border border-neu-line/60 bg-white/60 px-3 py-2"
                      >
                        <div className="min-w-0">
                          <p className="truncate text-[12px] font-semibold text-sand-100">
                            {displayUser(u)}
                          </p>
                          <p className="truncate text-[10.5px] text-sand-100/60">
                            {[u.phone, u.email].filter(Boolean).join(" · ") || u.role}
                          </p>
                        </div>
                        <button
                          type="button"
                          disabled={alreadyAdded || busyKey === `add:${u.id}`}
                          onClick={() => addUserToCode(manageRow.id, u)}
                          className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-leaf-600 px-2.5 py-1.5 text-[11px] font-semibold text-white transition hover:bg-leaf-700 disabled:bg-black/15 disabled:text-sand-100/50"
                        >
                          {busyKey === `add:${u.id}` ? (
                            <Loader2 className="h-3 w-3 animate-spin" />
                          ) : (
                            <UserPlus className="h-3 w-3" />
                          )}
                          {alreadyAdded ? (
                            <BiText bn="যুক্ত আছে" en="Added" />
                          ) : (
                            <BiText bn="যোগ করুন" en="Add" />
                          )}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </div>
        </div>
      ) : null}

      {/* Delete confirmation modal */}
      {deleteTarget ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-[2px]"
          onClick={() => setDeleteTarget(null)}
        >
          <div
            className="w-full max-w-md space-y-3 rounded-2xl border border-neu-line bg-neu-surface p-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 className="text-[15px] font-bold text-sand-100">
              <BiText bn="অ্যাক্সেস কোড মুছে ফেলবেন?" en="Delete access code?" />
            </h2>
            <p className="text-[12.5px] text-sand-100/75">
              <BiText
                bn={`"${deleteTarget.code}" কোডটি স্থায়ীভাবে মুছে যাবে।`}
                en={`Code "${deleteTarget.code}" will be permanently deleted.`}
              />
              {deleteTarget.redeemers.length > 0 ? (
                <span className="mt-1 block font-medium text-red-700">
                  <BiText
                    bn={`এই কোডটি ${deleteTarget.redeemers.length} জন ইউজার ব্যবহার করেছেন।`}
                    en={`${deleteTarget.redeemers.length} user(s) have redeemed this code.`}
                  />
                </span>
              ) : null}
            </p>
            {deleteTarget.redeemers.length > 0 ? (
              <label className="flex cursor-pointer items-center gap-2 rounded-xl bg-red-500/10 px-3 py-2 text-[11.5px] text-red-800">
                <input
                  type="checkbox"
                  checked={revokeSubsOnDelete}
                  onChange={(e) => setRevokeSubsOnDelete(e.target.checked)}
                />
                <BiText
                  bn="যুক্ত ইউজারদের সাবস্ক্রিপশনগুলোও বাতিল করুন"
                  en="Also cancel linked user subscriptions"
                />
              </label>
            ) : null}
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="btn-ghost btn-sm"
              >
                <BiText bn="না, থাক" en="Cancel" />
              </button>
              <button
                type="button"
                disabled={busyKey === `del:${deleteTarget.id}`}
                onClick={confirmDelete}
                className="inline-flex items-center gap-1.5 rounded-xl bg-red-600 px-3.5 py-2 text-[12px] font-semibold text-white transition hover:bg-red-700 disabled:opacity-50"
              >
                {busyKey === `del:${deleteTarget.id}` ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Trash2 className="h-3.5 w-3.5" />
                )}
                <BiText bn="হ্যাঁ, মুছে ফেলুন" en="Delete Code" />
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
