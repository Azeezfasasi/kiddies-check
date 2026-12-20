"use client";

import { useEffect, useState } from "react";
import axios from "axios";
import { Users } from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { roleLabel } from "@/utils/roles";
import { BarList, ChartCard, ChartEmpty, DataTable, Figure, type BarRow } from "./charts/kit";

/**
 * Accounts by role. Roles have no order and the reader compares their sizes, so this is a
 * ranked bar list in a single colour (largest first) rather than a pie with a colour per role.
 */
export default function UserChart({ schoolId = null }: { schoolId?: string | null }) {
  const { token } = useAuth();
  const [rows, setRows] = useState<BarRow[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [scoped, setScoped] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try {
        const sid = schoolId || localStorage.getItem("activeSchoolId") || localStorage.getItem("schoolId");
        const res = await axios.get(`/api/users${sid ? `?schoolId=${sid}&limit=1000` : "?limit=1000"}`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        const users = res.data.users || res.data.data || res.data || [];
        const counts = new Map<string, number>();
        if (Array.isArray(users)) for (const u of users) counts.set(u.role || "user", (counts.get(u.role || "user") || 0) + 1);
        if (cancelled) return;
        setRows(
          [...counts.entries()]
            // One series, one colour: no swatch needed beside each name
            .map(([role, value]) => ({ key: role, label: roleLabel(role), value }))
            .sort((a, b) => b.value - a.value || a.label.localeCompare(b.label))
        );
        setTotal(Array.isArray(users) ? users.length : 0);
        setScoped(!!sid);
        setError("");
      } catch (err) {
        console.error("Error fetching users:", err);
        if (!cancelled) setError("Couldn't load people by role.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    load();
    const interval = setInterval(() => token && document.visibilityState === "visible" && load(), 5 * 60 * 1000);
    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [token, schoolId]);

  const table = <DataTable columns={["Role", "People", "Share"]} rows={rows.map((r) => [r.label, r.value, `${total ? Math.round((r.value / total) * 100) : 0}%`])} />;

  return (
    <ChartCard title="People by role" subtitle={scoped ? "Accounts linked to this school" : "All accounts on KiddiesCheck"} table={rows.length ? table : undefined}>
      {loading ? (
        <div className="h-48 animate-pulse rounded-xl bg-slate-50" aria-label="Loading people by role" />
      ) : error ? (
        <ChartEmpty>{error}</ChartEmpty>
      ) : rows.length === 0 ? (
        <ChartEmpty>No accounts yet.</ChartEmpty>
      ) : (
        <div className="grid gap-6 md:grid-cols-[13rem_1fr] md:items-start">
          <Figure emphasis icon={Users} label="People" value={total.toLocaleString()} note={`${rows.length} role${rows.length === 1 ? "" : "s"}`} />
          <BarList rows={rows} total={total} />
        </div>
      )}
    </ChartCard>
  );
}
