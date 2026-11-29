import { useState } from "react";
import { Check, Plus, X } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  isPresetTechnology,
  toggleTechnology,
  validateCustomTechnology,
  type ConfigOptions,
} from "@/lib/interviewConfigForm";

interface TechnologyPickerProps {
  options: Pick<ConfigOptions, "presetTechnologies" | "technologyLimits">;
  selected: string[];
  onChange: (next: string[]) => void;
  disabled?: boolean;
}

const chipBase =
  "inline-flex min-h-9 items-center gap-1.5 rounded-full border border-[#121212] px-3.5 text-sm font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#b83804] focus-visible:ring-offset-2 focus-visible:ring-offset-[#dfdcce] disabled:cursor-not-allowed disabled:opacity-60";

/** Multi-select for preset technologies plus user-defined ones. */
export function TechnologyPicker({ options, selected, onChange, disabled }: TechnologyPickerProps) {
  const [draft, setDraft] = useState("");
  const [error, setError] = useState("");
  const { maxTotal, customMaxLength } = options.technologyLimits;
  const customSelected = selected.filter((t) => !isPresetTechnology(t, options));

  function addCustom() {
    const result = validateCustomTechnology(draft, selected, options);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setError("");
    setDraft("");
    onChange([...selected, result.value]);
  }

  return (
    <div>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Preset technologies">
        {options.presetTechnologies.map((name) => {
          const active = selected.includes(name);
          return (
            <button
              key={name}
              type="button"
              aria-pressed={active}
              disabled={disabled || (!active && selected.length >= maxTotal)}
              onClick={() => onChange(toggleTechnology(selected, name, options))}
              className={cn(
                chipBase,
                active ? "bg-[#121212] text-[#f4f1e4]" : "bg-[#e6e4d5] text-[#121212] hover:bg-[#d8d4c1]",
              )}
            >
              {active && <Check className="h-3.5 w-3.5" aria-hidden="true" />}
              {name}
            </button>
          );
        })}
      </div>

      {customSelected.length > 0 && (
        <ul className="mt-3 flex flex-wrap gap-2" aria-label="Custom technologies">
          {customSelected.map((name) => (
            <li key={name}>
              <span className={cn(chipBase, "border-dashed bg-[#b83804]/10 pr-1.5 text-[#121212]")}>
                {name}
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => onChange(selected.filter((t) => t !== name))}
                  aria-label={`Remove ${name}`}
                  className="rounded-full p-1 hover:bg-[#121212]/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#b83804]"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </span>
            </li>
          ))}
        </ul>
      )}

      <div className="mt-4 flex gap-2">
        <input
          type="text"
          value={draft}
          disabled={disabled}
          maxLength={customMaxLength + 8}
          onChange={(e) => {
            setDraft(e.target.value);
            if (error) setError("");
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              addCustom();
            }
          }}
          placeholder="Add another technology, e.g. Spring Boot"
          aria-label="Add a custom technology"
          aria-invalid={error ? true : undefined}
          aria-describedby="custom-tech-feedback"
          className="h-11 min-w-0 flex-1 rounded-xl border border-[#121212] bg-[#e6e4d5] px-3.5 text-sm font-semibold text-[#121212] placeholder:text-[#121212]/45 focus:border-[#b83804] focus:outline-none focus:ring-2 focus:ring-[#b83804]/30 disabled:opacity-60"
        />
        <button
          type="button"
          onClick={addCustom}
          disabled={disabled || draft.trim() === ""}
          className="inline-flex h-11 items-center gap-1.5 rounded-xl border border-[#121212] bg-[#e6e4d5] px-4 text-sm font-bold text-[#121212] transition-colors hover:bg-[#d8d4c1] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#b83804] disabled:cursor-not-allowed disabled:opacity-50"
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          Add
        </button>
      </div>

      <p id="custom-tech-feedback" className="mt-2 flex justify-between gap-3 text-xs font-semibold" aria-live="polite">
        <span className={error ? "font-bold text-[#8f2a02]" : "text-[#121212]/65"}>
          {error || "Press Enter to add. Letters, digits, spaces and . + # / _ -"}
        </span>
        <span className="shrink-0 font-mono text-[#121212]/65">
          {selected.length}/{maxTotal}
        </span>
      </p>
    </div>
  );
}
