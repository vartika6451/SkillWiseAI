import type { InterviewPlan, SavedConfiguration } from "./interviewConfigForm";

export interface PromptTurn {
  role: "user" | "assistant";
  text: string;
}

const ACRONYMS: Record<string, string> = { dsa: "DSA", sde: "SDE", hr: "HR" };

/** "FULL_STACK_DEVELOPER" -> "Full Stack Developer" */
export function humanizeEnum(value: string): string {
  return value
    .toLowerCase()
    .split("_")
    .map((w) => ACRONYMS[w] ?? w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ");
}

export interface PlannedPromptInput {
  configuration: Pick<
    SavedConfiguration,
    "targetRole" | "experienceLevel" | "interviewType" | "difficulty" | "technologies"
  >;
  plan: InterviewPlan;
  /** 1-based number of the question the interviewer is about to ask. */
  questionNumber: number;
  history: PromptTurn[];
  githubSummary?: string | null;
  resumeSummary?: string | null;
}

/**
 * Prompt for the next interviewer question when the interview has a generated plan.
 * The plan decides the topic and target difficulty of each question; the model decides
 * the wording and reacts to the candidate's previous answer.
 */
export function buildPlannedPrompt({
  configuration,
  plan,
  questionNumber,
  history,
  githubSummary,
  resumeSummary,
}: PlannedPromptInput): string {
  const step = plan.difficultyProgression[questionNumber - 1] ?? plan.difficultyProgression.at(-1);
  const adaptive = configuration.difficulty === "ADAPTIVE";
  const stack = configuration.technologies.length > 0 ? configuration.technologies.join(", ") : "not specified";

  const context: string[] = [];
  if (githubSummary) context.push(`Candidate GitHub data: ${githubSummary}`);
  if (resumeSummary) context.push(`Candidate resume data: ${resumeSummary}`);

  return `You are a professional, friendly, expert interviewer running a mock interview.

Interview setup:
- Role: ${humanizeEnum(configuration.targetRole)}
- Experience level: ${humanizeEnum(configuration.experienceLevel)}
- Interview type: ${humanizeEnum(configuration.interviewType)}
- Difficulty setting: ${humanizeEnum(configuration.difficulty)}
- Technologies: ${stack}

Interview plan: ${plan.summary}
Follow-up strategy: ${plan.followUpStrategy}

We are currently on Question ${questionNumber} of ${plan.questionCount}.
Planned topic for this question: ${step?.topic ?? "open choice within the plan"}
Planned difficulty for this question: ${step?.difficulty ?? "Medium"}${
    adaptive ? ". Difficulty is adaptive: make it harder if the candidate answered strongly, easier if they struggled." : ""
  }
${context.length > 0 ? `\n${context.join("\n")}\n` : ""}
Here is the conversation history so far:
${history.map((h) => `${h.role === "user" ? "Candidate" : "Interviewer"}: ${h.text}`).join("\n")}

Read the candidate's last answer and ask the next question.
- Ask EXACTLY ONE question and do not repeat earlier questions.
- If the last answer was vague or incomplete, probe it briefly on the same topic instead of moving on, following the follow-up strategy.
- Stay on the planned topic and difficulty unless the answer calls for a follow-up.
- Only refer to candidate details that appear in the data above. Do not invent projects or experience.
- Keep your response short (2-3 sentences), professional, and encouraging.`;
}
