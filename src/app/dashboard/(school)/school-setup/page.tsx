"use client";

import { useEffect, useState } from "react";
import { ListChecks, School } from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { EmptyState, LoadingBlock, PageHeader, btn } from "@/components/dashboard-ui";
import { headerSchoolId, RefreshButton, SetupChecklist, SetupSummaryPanel, useSchoolSetup } from "@/components/school-setup/SchoolSetup";
import { hasAllSchoolAccess } from "@/utils/roles";

const CAN_SEE = ["school-leader", "learning-specialist"];

/** The school setup checklist for the school selected in the header. */
export default function SchoolSetupPage() {
  const { user, loading: authLoading } = useAuth();
  const [schoolId, setSchoolId] = useState("");
  const [ready, setReady] = useState(false);
  useEffect(() => {
    setSchoolId(headerSchoolId());
    setReady(true);
  }, []);
  const { data, loading, refreshing, error, reload } = useSchoolSetup(schoolId);

  const allowed = !!user && (CAN_SEE.includes(user.role) || hasAllSchoolAccess(user.role));

  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader
        eyebrow="School setup"
        title="Setup checklist"
        subtitle={data ? `What's still unfinished at ${data.school.name}, and where to fix it.` : "What's still unfinished at your school, and where to fix it."}
        actions={allowed && schoolId ? <RefreshButton data={data} refreshing={refreshing} onRefresh={() => reload(true)} /> : undefined}
      />
      {authLoading || !ready ? (
        <LoadingBlock label="Loading…" />
      ) : !allowed ? (
        <EmptyState icon={ListChecks} title="Not available" text="The setup checklist is for school leaders and learning specialists." />
      ) : !schoolId ? (
        <EmptyState icon={School} title="Choose a school first" text="Pick a school in the header to see its setup checklist." />
      ) : loading && !data ? (
        <LoadingBlock label="Checking your school's setup…" />
      ) : error && !data ? (
        <EmptyState
          icon={ListChecks}
          title="The checklist couldn't be loaded"
          text={error}
          action={
            <button type="button" onClick={() => reload()} className={btn.primary}>
              Try again
            </button>
          }
        />
      ) : data ? (
        <div className="space-y-8">
          <SetupSummaryPanel data={data} />
          <SetupChecklist data={data} onChanged={() => reload(true)} />
        </div>
      ) : null}
    </div>
  );
}
