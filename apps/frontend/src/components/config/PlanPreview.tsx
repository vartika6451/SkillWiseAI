import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import type { InterviewPlan } from "@/lib/interviewConfigForm";

const DIFFICULTY_STYLE: Record<string, string> = {
  Easy: "bg-[#e6e4d5] text-[#121212]",
  Medium: "bg-[#7a7dcd]/40 text-[#121212]",
  Hard: "bg-[#b83804] text-white",
};

function Block({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="border-t border-[#121212]/15 py-5 first:border-t-0 first:pt-0 last:pb-0">
      <h3 className="mb-3 text-sm font-extrabold tracking-tight text-[#121212]">{title}</h3>
      {children}
    </section>
  );
}

/** Read-only view of the AI-generated interview plan. */
export function PlanPreview({ plan }: { plan: InterviewPlan }) {
  return (
    <div className="rounded-2xl border border-[#121212] bg-[#dfdcce] p-5 sm:p-8">
      <p className="text-sm font-semibold leading-relaxed text-[#121212]/85">{plan.summary}</p>

      <div className="mt-5">
        <Block title="Topics to cover">
          <ul className="space-y-2.5">
            {plan.topics.map((topic) => (
              <li key={topic.name} className="text-sm">
                <span className="font-bold text-[#121212]">{topic.name}</span>
                <span className="font-semibold text-[#121212]/70"> · {topic.rationale}</span>
              </li>
            ))}
          </ul>
        </Block>

        <Block title="Opening questions">
          <ol className="space-y-3">
            {plan.initialQuestions.map((q, i) => (
              <li key={q.question} className="flex gap-3 text-sm">
                <span className="mt-0.5 font-mono text-xs font-bold text-[#b83804]">{i + 1}</span>
                <div>
                  <p className="font-semibold leading-relaxed text-[#121212]">{q.question}</p>
                  <p className="mt-0.5 text-xs font-semibold text-[#121212]/60">
                    {q.topic} · {q.difficulty}
                  </p>
                </div>
              </li>
            ))}
          </ol>
        </Block>

        <Block title={`Difficulty progression · ${plan.questionCount} questions, about ${plan.estimatedMinutesPerQuestion} min each`}>
          <ol className="flex flex-wrap gap-2">
            {plan.difficultyProgression.map((s) => (
              <li
                key={s.step}
                title={s.topic}
                className={cn(
                  "flex items-center gap-2 rounded-lg border border-[#121212] px-2.5 py-1.5 text-xs font-bold",
                  DIFFICULTY_STYLE[s.difficulty],
                )}
              >
                <span className="font-mono opacity-70">{s.step}</span>
                <span className="max-w-[10rem] truncate">{s.topic}</span>
                <span className="opacity-80">{s.difficulty}</span>
              </li>
            ))}
          </ol>
        </Block>

        <Block title="Follow-up strategy">
          <p className="text-sm font-semibold leading-relaxed text-[#121212]/85">{plan.followUpStrategy}</p>
        </Block>
      </div>
    </div>
  );
}
