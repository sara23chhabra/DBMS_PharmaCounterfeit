import * as S from "@radix-ui/react-select";
import { Check, ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";

export interface Option { value: string; label: string; hint?: string }

/** shadcn-style select on Radix, restyled to the palette. Use value "" for none. */
export function Select({
  value, onValueChange, options, placeholder, id, tone = "dark", className, disabled,
}: {
  value: string; onValueChange: (v: string) => void; options: Option[]; placeholder?: string; id?: string;
  tone?: "dark" | "light"; className?: string; disabled?: boolean;
}) {
  const NONE = "__none__";
  return (
    <S.Root value={value === "" ? NONE : value} onValueChange={(v) => onValueChange(v === NONE ? "" : v)} disabled={disabled}>
      <S.Trigger id={id}
        className={cn(
          "flex h-10 w-full items-center justify-between gap-2 rounded-lg border px-3 text-left text-sm disabled:opacity-50",
          tone === "dark" ? "border-slate bg-cadet-deep text-tan-light focus:border-tan" : "border-coffee-light bg-white/60 text-cadet focus:border-coffee",
          className,
        )}>
        <span className="truncate"><S.Value placeholder={placeholder} /></span>
        <S.Icon><ChevronDown className="h-4 w-4 opacity-70" /></S.Icon>
      </S.Trigger>
      <S.Portal>
        <S.Content position="popper" sideOffset={4}
          className={cn(
            "z-[80] max-h-[320px] min-w-[var(--radix-select-trigger-width)] overflow-hidden rounded-lg border shadow-plate",
            tone === "dark" ? "border-cadet-light bg-cadet text-slate-mist" : "border-coffee-light bg-parchment text-cadet",
          )}>
          <S.Viewport className="p-1">
            {placeholder && (
              <S.Item value={NONE} className="cursor-pointer rounded px-2 py-1.5 text-sm opacity-70 outline-none data-[highlighted]:bg-cadet-light/50">
                <S.ItemText>{placeholder}</S.ItemText>
              </S.Item>
            )}
            {options.map((o) => (
              <S.Item key={o.value} value={o.value}
                className={cn(
                  "relative flex cursor-pointer select-none items-center rounded py-1.5 pl-7 pr-2 text-sm outline-none",
                  tone === "dark" ? "data-[highlighted]:bg-cadet-light data-[highlighted]:text-tan" : "data-[highlighted]:bg-tan-light",
                )}>
                <S.ItemIndicator className="absolute left-2"><Check className="h-3.5 w-3.5" /></S.ItemIndicator>
                <S.ItemText>{o.label}</S.ItemText>
                {o.hint && <span className="ml-2 text-xs opacity-60">{o.hint}</span>}
              </S.Item>
            ))}
          </S.Viewport>
        </S.Content>
      </S.Portal>
    </S.Root>
  );
}
