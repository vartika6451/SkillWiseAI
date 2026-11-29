import { Loader2, Mic, Pause, Play, Square, Timer, Volume2 } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  DIFFICULTY_LABEL,
  QUESTION_TYPE_LABEL,
  formatClock,
  type EngineQuestion,
} from "@/lib/interviewEngineLogic";

export type VoiceState = "ai-speaking" | "candidate-listening" | "processing" | "paused" | "idle";

interface SessionBarProps {
  question: EngineQuestion | null;
  questionNumber: number;
  remainingSeconds: number | null;
  timeUp: boolean;
  paused: boolean;
  voiceState: VoiceState;
  /** True while the candidate's speech is being transcribed. */
  candidateSpeaking: boolean;
  /** Disables pause and end while an answer is being processed. */
  busy: boolean;
  onPause: () => void;
  onResume: () => void;
  onEnd: () => void;
}

const DIFFICULTY_STYLE = {
  EASY: "bg-[#e6e4d5] text-[#121212]",
  MEDIUM: "bg-[#7a7dcd]/40 text-[#121212]",
  HARD: "bg-[#b83804] text-white",
} as const;

function VoiceIndicator({ voiceState, candidateSpeaking }: Pick<SessionBarProps, "voiceState" | "candidateSpeaking">) {
  if (voiceState === "ai-speaking") {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-700" role="status">
        <Volume2 className="h-3.5 w-3.5 animate-pulse" aria-hidden="true" />
        Interviewer speaking
      </span>
    );
  }
  if (voiceState === "candidate-listening") {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-bold text-red-600" role="status">
        <Mic className={cn("h-3.5 w-3.5", candidateSpeaking && "animate-pulse")} aria-hidden="true" />
        {candidateSpeaking ? "You are speaking" : "Your turn"}
      </span>
    );
  }
  if (voiceState === "processing") {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#121212]/70" role="status">
        <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
        Interviewer is thinking
      </span>
    );
  }
  if (voiceState === "paused") {
    return <span className="text-xs font-bold text-[#121212]/70">Paused</span>;
  }
  return null;
}

/** Interview progress: question, topic, difficulty, countdown, voice indicators and controls. */
export function SessionBar({
  question,
  questionNumber,
  remainingSeconds,
  timeUp,
  paused,
  voiceState,
  candidateSpeaking,
  busy,
  onPause,
  onResume,
  onEnd,
}: SessionBarProps) {
  const lowTime = remainingSeconds !== null && remainingSeconds <= 120;
  const button =
    "inline-flex h-9 items-center gap-1.5 rounded-xl border border-[#121212] bg-[#e6e4d5] px-3 text-xs font-bold text-[#121212] transition-colors hover:bg-[#d8d4c1] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#b83804] disabled:cursor-not-allowed disabled:opacity-50";

  return (
    <section
      aria-label="Interview progress"
      className="relative z-10 mb-4 w-full max-w-5xl shrink-0 rounded-2xl border border-[#121212] bg-[#dfdcce] px-4 py-3 shadow-xs"
    >
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <span className="text-sm font-extrabold">Question {Math.max(1, questionNumber)}</span>
          {question && (
            <>
              <span className="max-w-[14rem] truncate rounded-md border border-[#121212]/30 bg-[#e6e4d5] px-2 py-0.5 text-xs font-bold" title={question.topic}>
                {question.topic}
              </span>
              <span className={cn("rounded-md border border-[#121212] px-2 py-0.5 text-xs font-bold", DIFFICULTY_STYLE[question.difficulty])}>
                {DIFFICULTY_LABEL[question.difficulty]}
              </span>
              <span className="text-xs font-semibold text-[#121212]/60">
                {QUESTION_TYPE_LABEL[question.questionType] ?? question.questionType}
              </span>
            </>
          )}
        </div>

        <div className="ml-auto flex flex-wrap items-center gap-3">
          <VoiceIndicator voiceState={voiceState} candidateSpeaking={candidateSpeaking} />

          {remainingSeconds !== null && (
            <span
              className={cn(
                "inline-flex items-center gap-1.5 rounded-lg border border-[#121212] px-2.5 py-1 font-mono text-sm font-bold tabular-nums",
                lowTime ? "bg-[#b83804] text-white" : "bg-[#e6e4d5]",
              )}
              aria-label={`Time remaining ${formatClock(remainingSeconds)}`}
            >
              <Timer className="h-3.5 w-3.5" aria-hidden="true" />
              {formatClock(remainingSeconds)}
            </span>
          )}

          {paused ? (
            <button type="button" className={button} onClick={onResume}>
              <Play className="h-3.5 w-3.5" aria-hidden="true" />
              Resume
            </button>
          ) : (
            <button type="button" className={button} onClick={onPause} disabled={busy}>
              <Pause className="h-3.5 w-3.5" aria-hidden="true" />
              Pause
            </button>
          )}
          <button type="button" className={cn(button, "text-[#8f2a02]")} onClick={onEnd} disabled={busy}>
            <Square className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
            End interview
          </button>
        </div>
      </div>

      {timeUp && !paused && (
        <p role="alert" className="mt-2 text-xs font-bold text-[#8f2a02]">
          Time is up. Your next answer will be the last one.
        </p>
      )}

      {question && (
        <p className="mt-2 line-clamp-3 text-sm font-semibold leading-relaxed text-[#121212]">{question.question}</p>
      )}
    </section>
  );
}
