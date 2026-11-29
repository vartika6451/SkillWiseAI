import { SegmentedControl } from "./SegmentedControl";

interface DurationSelectorProps {
  durations: number[];
  value: number | null;
  onChange: (value: number) => void;
  disabled?: boolean;
}

export function DurationSelector({ durations, value, onChange, disabled }: DurationSelectorProps) {
  return (
    <SegmentedControl
      name="duration"
      legend="Duration"
      options={durations.map((minutes) => ({ value: minutes, label: `${minutes} min` }))}
      value={value}
      onChange={onChange}
      disabled={disabled}
    />
  );
}
