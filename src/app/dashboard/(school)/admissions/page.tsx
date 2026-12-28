"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { ClipboardList, School, Settings2 } from "lucide-react";
import toast from "react-hot-toast";
import { EmptyState, LoadingBlock, PageHeader } from "@/components/dashboard-ui";
import { api } from "@/components/payroll/PayrollUi";
import ApplicationsTab, { type Application, type ListData } from "@/components/admissions/ApplicationsTab";
import FormSetup from "@/components/admissions/FormSetup";

type Tab = "applications" | "form";

function AdmissionsPage() {
  const router = useRouter();
  const params = useSearchParams();
  const [schoolId, setSchoolId] = useState("");
  const [noSchool, setNoSchool] = useState(false);
  const [data, setData] = useState<ListData | null>(null);
  const [failed, setFailed] = useState("");
  const tab: Tab = params.get("tab") === "form" ? "form" : "applications";
  const openId = params.get("application");

  const setTab = (t: Tab) => router.replace(t === "form" ? "/dashboard/admissions?tab=form" : "/dashboard/admissions", { scroll: false });

  const load = useCallback(async (school: string) => {
    try {
      setData(await api(`/api/admissions?schoolId=${school}`, "GET"));
      setFailed("");
    } catch (error) {
      setFailed((error as Error).message);
      toast.error((error as Error).message);
    }
  }, []);

  useEffect(() => {
    if (!localStorage.getItem("token")) {
      router.push("/login");
      return;
    }
    const stored = localStorage.getItem("activeSchoolId") || localStorage.getItem("schoolId");
    if (!stored) {
      setNoSchool(true);
      return;
    }
    setSchoolId(stored);
    load(stored);
  }, [router, load]);

  const changed = (a: Application) =>
    setData((d) => {
      if (!d) return d;
      const old = d.applications.find((x) => x.id === a.id);
      const stats = { ...d.stats };
      if (old) stats[old.status] -= 1;
      stats[a.status] += 1;
      return { ...d, stats, applications: d.applications.map((x) => (x.id === a.id ? a : x)) };
    });

  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader eyebrow="School" title="Admissions" subtitle="Your online application form, and every application for a place from new families." />
      {noSchool ? (
        <EmptyState icon={School} title="Choose a school first" text="Pick a school with the school switcher at the top of the page." />
      ) : !data ? (
        failed ? <EmptyState icon={ClipboardList} title="Couldn't load admissions" text={failed} /> : <LoadingBlock label="Loading applications…" />
      ) : (
        <>
          {data.canEdit && (
            <div className="mb-6 inline-flex rounded-xl bg-white p-1 ring-1 ring-slate-200" role="tablist" aria-label="Admissions">
              {(
                [
                  ["applications", "Applications", ClipboardList],
                  ["form", "Form setup", Settings2],
                ] as const
              ).map(([key, label, Icon]) => (
                <button
                  key={key}
                  type="button"
                  role="tab"
                  aria-selected={tab === key}
                  onClick={() => setTab(key)}
                  className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium transition ${tab === key ? "bg-kc-navy text-white" : "text-slate-600 hover:bg-slate-100"}`}
                >
                  <Icon className="h-4 w-4" aria-hidden="true" /> {label}
                </button>
              ))}
            </div>
          )}
          {tab === "form" && data.canEdit ? (
            <FormSetup schoolId={schoolId} canEdit={data.canEdit} onSaved={(form) => setData((d) => (d ? { ...d, form } : d))} />
          ) : (
            <ApplicationsTab data={data} onChanged={changed} onSetup={() => setTab("form")} openId={openId} />
          )}
        </>
      )}
    </div>
  );
}

export default function Page() {
  return (
    <Suspense fallback={<LoadingBlock label="Loading applications…" />}>
      <AdmissionsPage />
    </Suspense>
  );
}
