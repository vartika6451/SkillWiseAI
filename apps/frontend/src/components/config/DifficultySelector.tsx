import type { Option } from "@/lib/interviewConfigForm";
import { SegmentedControl } from "./SegmentedControl";

const DESCRIPTIONS: Record<string, string> = {
  EASY: "Fundamentals and straightforward scenarios.",
  MEDIUM: "Typical interview depth with some trade-off questions.",
  HARD: "Edge cases, trade-offs and depth.",
  ADAPTIVE: "Starts moderate, then adjusts to how you answer.",
};

interface DifficultySelectorProps {
  difficulties: Option[];
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
}

export function DifficultySelector({ difficulties, value, onChange, disabled }: DifficultySelectorProps) {
  return (
    <div>
      <SegmentedControl
        name="difficulty"
        legend="Difficulty"
        options={difficulties}
        value={value || null}
        onChange={onChange}
        disabled={disabled}
      />
      {DESCRIPTIONS[value] && <p className="mt-2 text-xs font-semibold text-[#121212]/70">{DESCRIPTIONS[value]}</p>}
    </div>
  );
}
