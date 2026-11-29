import { cn } from "@/lib/utils";

export interface SegmentedOption<T extends string | number> {
  value: T;
  label: string;
}

interface SegmentedControlProps<T extends string | number> {
  /** Radio group name. Must be unique on the page. */
  name: string;
  /** Accessible group label. */
  legend: string;
  options: SegmentedOption<T>[];
  value: T | null;
  onChange: (value: T) => void;
  /** Tailwind grid-cols classes. */
  columns?: string;
  disabled?: boolean;
}

/**
 * Single-choice control built on native radio inputs, so keyboard
 * navigation and screen-reader semantics come from the browser.
 */
export function SegmentedControl<T extends string | number>({
  name,
  legend,
  options,
  value,
  onChange,
  columns = "grid-cols-2 sm:grid-cols-4",
  disabled,
}: SegmentedControlProps<T>) {
  return (
    <fieldset disabled={disabled} className="min-w-0 border-0 p-0">
      <legend className="sr-only">{legend}</legend>
      <div className={cn("grid gap-2", columns)}>
        {options.map((option) => (
          <label key={String(option.value)} className="relative cursor-pointer has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-60">
            <input
              type="radio"
              name={name}
              value={String(option.value)}
              checked={value === option.value}
              onChange={() => onChange(option.value)}
              className="peer sr-only"
            />
            <span
              className={cn(
                "flex min-h-11 items-center justify-center rounded-xl border border-[#121212] bg-[#e6e4d5] px-3 py-2 text-center text-sm font-bold text-[#121212] transition-colors",
                "hover:bg-[#d8d4c1] peer-checked:bg-[#121212] peer-checked:text-[#f4f1e4]",
                "peer-focus-visible:ring-2 peer-focus-visible:ring-[#b83804] peer-focus-visible:ring-offset-2 peer-focus-visible:ring-offset-[#dfdcce]",
              )}
            >
              {option.label}
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
