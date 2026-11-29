import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { Option } from "@/lib/interviewConfigForm";

interface SelectFieldProps {
  id: string;
  options: Option[];
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  invalid?: boolean;
  disabled?: boolean;
}

/** Themed single-select dropdown (Radix). An empty value shows the placeholder. */
export function SelectField({ id, options, value, onChange, placeholder, invalid, disabled }: SelectFieldProps) {
  return (
    <Select value={value} onValueChange={onChange} disabled={disabled}>
      <SelectTrigger
        id={id}
        aria-invalid={invalid || undefined}
        className="h-11 w-full rounded-xl border-[#121212] bg-[#e6e4d5] text-sm font-bold text-[#121212] hover:bg-[#d8d4c1] focus-visible:border-[#b83804] focus-visible:ring-[#b83804]/30 data-[placeholder]:text-[#121212]/55 [&_svg:not([class*='text-'])]:text-[#121212]"
      >
        <SelectValue placeholder={placeholder} />
      </SelectTrigger>
      <SelectContent className="max-h-72 border-[#121212] bg-[#e6e4d5] text-[#121212]">
        {options.map((option) => (
          <SelectItem key={option.value} value={option.value} className="font-semibold">
            {option.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
