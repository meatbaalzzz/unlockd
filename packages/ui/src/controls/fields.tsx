import { useId, useRef, type CSSProperties, type InputHTMLAttributes, type ReactNode, type Ref } from "react";
import { Tooltip } from "./Tooltip";
import { useIndicator } from "./indicator";
import "./controls.css";

export interface TextFieldProps extends Omit<InputHTMLAttributes<HTMLInputElement>, "size" | "prefix"> {
  ref?: Ref<HTMLInputElement>;
  label: string;
  /** Keeps the label for assistive technology only. */
  hideLabel?: boolean;
  hint?: ReactNode;
  /** What happened and what to do next. Marks the field invalid. */
  error?: ReactNode;
  prefix?: ReactNode;
  /** Usually an IconButton, such as "Show password". */
  suffix?: ReactNode;
}

export function TextField({
  label, hideLabel = false, hint, error, prefix, suffix, id, className, ...rest
}: TextFieldProps) {
  const fallback = useId();
  const field = id ?? fallback;
  const note = error ? `${field}-error` : hint ? `${field}-hint` : undefined;
  return (
    <div className={className ? `u-field ${className}` : "u-field"} data-invalid={error ? "" : undefined}>
      <label htmlFor={field} className={hideLabel ? "u-visually-hidden" : "u-field__label"}>{label}</label>
      <span className="u-field__box">
        {prefix}
        <input
          {...rest}
          id={field}
          className="u-field__input"
          aria-invalid={error ? true : undefined}
          aria-describedby={[rest["aria-describedby"], note].filter(Boolean).join(" ") || undefined}
        />
        {suffix}
      </span>
      {/* Present from the start, so an error that appears later is announced. */}
      <span className="u-field__error" id={`${field}-error`} role="alert">{error}</span>
      {hint && !error ? <span className="u-field__hint" id={`${field}-hint`}>{hint}</span> : null}
    </div>
  );
}

export interface SwitchProps extends Omit<InputHTMLAttributes<HTMLInputElement>, "type" | "role" | "onChange" | "size"> {
  ref?: Ref<HTMLInputElement>;
  label: string;
  description?: ReactNode;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
}

export function Switch({ label, description, checked, onCheckedChange, className, ...rest }: SwitchProps) {
  const id = useId();
  return (
    <label className={className ? `u-switch ${className}` : "u-switch"}>
      <span className="u-switch__text">
        <span id={`${id}-label`}>{label}</span>
        {description ? <span className="u-switch__note" id={`${id}-note`}>{description}</span> : null}
      </span>
      <input
        {...rest}
        type="checkbox"
        role="switch"
        className="u-switch__input"
        aria-labelledby={`${id}-label`}
        aria-describedby={description ? `${id}-note` : undefined}
        checked={checked}
        onChange={(event) => onCheckedChange(event.currentTarget.checked)}
      />
      <span className="u-switch__track" aria-hidden="true"><span /></span>
    </label>
  );
}

export interface SliderProps extends Omit<InputHTMLAttributes<HTMLInputElement>, "type" | "onChange" | "value" | "min" | "max" | "step" | "size"> {
  ref?: Ref<HTMLInputElement>;
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  /** Text for the value, both on screen and for assistive technology. */
  format?: (value: number) => string;
  onValueChange: (value: number) => void;
}

export function Slider({
  label, value, min, max, step = 1, format = String, onValueChange, id, className, ...rest
}: SliderProps) {
  const fallback = useId();
  const field = id ?? fallback;
  const share = max > min ? (Math.min(max, Math.max(min, value)) - min) / (max - min) : 0;
  return (
    <div className={className ? `u-slider ${className}` : "u-slider"}>
      <label htmlFor={field}>{label}</label>
      <output htmlFor={field} className="u-slider__value">{format(value)}</output>
      <input
        {...rest}
        id={field}
        type="range"
        className="u-slider__input"
        min={min}
        max={max}
        step={step}
        value={value}
        aria-valuetext={format(value)}
        style={{ "--share": share } as CSSProperties}
        onChange={(event) => onValueChange(event.currentTarget.valueAsNumber)}
      />
    </div>
  );
}

export interface SegmentOption<V extends string> {
  value: V;
  label: string;
  icon?: ReactNode;
  disabled?: boolean;
}

export interface SegmentedControlProps<V extends string> {
  /** Names the group. */
  label: string;
  options: readonly SegmentOption<V>[];
  value: V;
  onValueChange: (value: V) => void;
  /** Show icons only. Labels stay available to assistive technology and as tooltips. */
  iconsOnly?: boolean;
  size?: "sm" | "md";
  className?: string;
}

/** A radio group: Tab enters it, arrow keys move the choice. */
export function SegmentedControl<V extends string>({
  label, options, value, onValueChange, iconsOnly = false, size = "md", className,
}: SegmentedControlProps<V>) {
  const name = useId();
  const root = useRef<HTMLDivElement>(null);
  const indicator = useIndicator(root, value);
  return (
    <div
      ref={root}
      role="radiogroup"
      aria-label={label}
      className={className ? `u-segments ${className}` : "u-segments"}
      data-size={size}
    >
      <span ref={indicator} className="u-segments__indicator" aria-hidden="true" />
      {options.map((option) => {
        const item = (
        <label key={option.value} className="u-segments__item" data-current={option.value === value ? "" : undefined}>
          <input
            type="radio"
            name={name}
            value={option.value}
            checked={option.value === value}
            disabled={option.disabled}
            onChange={() => onValueChange(option.value)}
          />
          <span className="u-segments__face">
            {option.icon}
            <span className={iconsOnly ? "u-visually-hidden" : undefined}>{option.label}</span>
          </span>
        </label>
        );
        return iconsOnly ? <Tooltip key={option.value} label={option.label} naming>{item}</Tooltip> : item;
      })}
    </div>
  );
}

export interface ProgressProps {
  label: string;
  value: number;
  max: number;
  /** Text for assistive technology. Defaults to "value/max". */
  valueText?: string;
  /** Gold at 100 %. For achievement sets; leave off for ordinary work. */
  mastery?: boolean;
  /** Grows from empty when it appears. For one bar that leads a view, not for a wall of them. */
  grow?: boolean;
  className?: string;
}

export function Progress({ label, value, max, valueText, mastery = false, grow = false, className }: ProgressProps) {
  const share = max > 0 ? Math.min(1, Math.max(0, value / max)) : 0;
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={max}
      aria-valuenow={Math.min(max, Math.max(0, value))}
      aria-valuetext={valueText ?? `${value}/${max}`}
      className={className ? `u-progress ${className}` : "u-progress"}
      data-grow={grow ? "" : undefined}
      data-full={mastery && share === 1 ? "" : undefined}
      style={{ "--share": share } as CSSProperties}
    >
      <span />
    </div>
  );
}
