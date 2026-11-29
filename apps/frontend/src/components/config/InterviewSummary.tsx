import type { ReactNode } from "react";
import type { FormProblem, InterviewPreview, ProfileSummary } from "@/lib/interviewConfigForm";

interface InterviewSummaryProps {
  preview: InterviewPreview;
  profile: ProfileSummary;
  /** Reasons the form cannot be submitted yet. Hidden when empty. */
  problems?: FormProblem[];
  /** Primary action(s), rendered at the bottom. */
  actions: ReactNode;
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-4 border-b border-[#121212]/10 py-2.5 last:border-b-0">
      <dt className="shrink-0 text-xs font-bold uppercase tracking-wide text-[#121212]/60">{label}</dt>
      <dd className="min-w-0 text-right text-sm font-bold text-[#121212]">{children}</dd>
    </div>
  );
}

function Unset() {
  return <span className="font-semibold text-[#121212]/40">Not selected</span>;
}

function profileLine(profile: ProfileSummary): string {
  const parts: string[] = [];
  if (profile.repositoryCount > 0) {
    parts.push(`${profile.repositoryCount} ${profile.repositoryCount === 1 ? "repository" : "repositories"}`);
  }
  if (profile.hasResume) parts.push("your resume");
  return parts.length > 0
    ? `Questions will draw on ${parts.join(" and ")}.`
    : "No GitHub or resume data found. Questions will be based on your role and stack only.";
}

/** Live preview of the configured interview, shown beside the form. */
export function InterviewSummary({ preview, profile, problems = [], actions }: InterviewSummaryProps) {
  return (
    <aside
      aria-label="Interview summary"
      className="rounded-2xl border border-[#121212] bg-[#dfdcce] p-5 sm:p-6 lg:sticky lg:top-6"
    >
      <h2 className="text-base font-extrabold tracking-tight text-[#121212]">Interview summary</h2>

      <dl className="mt-3">
        <Row label="Role">{preview.role ?? <Unset />}</Row>
        <Row label="Level">{preview.level ?? <Unset />}</Row>
        <Row label="Type">{preview.type ?? <Unset />}</Row>
        <Row label="Difficulty">{preview.difficulty ?? <Unset />}</Row>
        <Row label="Duration">{preview.durationMinutes !== null ? `${preview.durationMinutes} minutes` : <Unset />}</Row>
        <Row label="Questions">
          {preview.questionCount !== null ? (
            <>
              {preview.questionCount}
              <span className="font-semibold text-[#121212]/65"> · about {preview.minutesPerQuestion} min each</span>
            </>
          ) : (
            <Unset />
          )}
        </Row>
      </dl>

      <div className="mt-3">
        <p className="text-xs font-bold uppercase tracking-wide text-[#121212]/60">Stack</p>
        {preview.technologies.length > 0 ? (
          <ul className="mt-2 flex flex-wrap gap-1.5">
            {preview.technologies.map((t) => (
              <li key={t} className="rounded-md border border-[#121212]/30 bg-[#e6e4d5] px-2 py-0.5 text-xs font-bold text-[#121212]">
                {t}
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-1 text-sm font-semibold text-[#121212]/40">None selected</p>
        )}
      </div>

      <p className="mt-4 text-xs font-semibold leading-relaxed text-[#121212]/70">{profileLine(profile)}</p>

      {problems.length > 0 && (
        <div className="mt-4 border-t border-[#121212]/15 pt-3" aria-live="polite">
          <p className="text-xs font-extrabold text-[#121212]">Before you continue</p>
          <ul className="mt-1.5 space-y-1">
            {problems.map((p) => (
              <li key={p.field} className="flex gap-2 text-xs font-semibold text-[#8f2a02]">
                <span aria-hidden="true">•</span>
                {p.message}
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="mt-5 flex flex-col gap-2">{actions}</div>
    </aside>
  );
}
