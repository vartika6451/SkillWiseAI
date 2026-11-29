import type { Option } from "@/lib/interviewConfigForm";
import { SelectField } from "./SelectField";

interface RoleSelectorProps {
  id: string;
  roles: Option[];
  value: string;
  onChange: (value: string) => void;
  invalid?: boolean;
  disabled?: boolean;
}

export function RoleSelector({ id, roles, value, onChange, invalid, disabled }: RoleSelectorProps) {
  return (
    <SelectField
      id={id}
      options={roles}
      value={value}
      onChange={onChange}
      placeholder="Select the role you are preparing for"
      invalid={invalid}
      disabled={disabled}
    />
  );
}
