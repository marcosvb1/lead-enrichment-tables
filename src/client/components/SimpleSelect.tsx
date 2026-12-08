import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/client/components/ui/select";

export interface Option {
  value: string;
  label: string;
}

/** A select over a short list of labelled options. */
export function SimpleSelect({
  value,
  onChange,
  options,
  id,
  testId,
  label,
  className = "w-full",
}: {
  value: string;
  onChange: (value: string) => void;
  options: Option[];
  id?: string;
  testId?: string;
  /** The accessible name when no <Label> points at it. */
  label?: string;
  className?: string;
}) {
  return (
    <Select
      items={options}
      value={value}
      onValueChange={(next) => {
        if (typeof next === "string") onChange(next);
      }}
    >
      <SelectTrigger id={id} data-testid={testId} aria-label={label} className={className}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {options.map((option) => (
          <SelectItem key={option.value} value={option.value}>
            {option.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
