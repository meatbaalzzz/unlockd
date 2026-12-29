import { Icon } from "@unlockd/ui";
import { useId } from "react";

interface SelectProps {
  label: string;
  value: string;
  onValueChange: (value: string) => void;
  options: readonly { value: string; label: string }[];
}

export function Select({ label, value, onValueChange, options }: SelectProps) {
  const id = useId();
  return (
    <div className="field">
      <label className="field__label" htmlFor={id}>{label}</label>
      <span className="select">
        <select id={id} value={value} onChange={(event) => onValueChange(event.currentTarget.value)}>
          {options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
        </select>
        <Icon name="chevron-down" size={16} />
      </span>
    </div>
  );
}
