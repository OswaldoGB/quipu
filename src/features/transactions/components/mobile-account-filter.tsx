"use client";

import { useRouter } from "next/navigation";
import { FormSelect, type FormSelectOption } from "@/components/ui/form-select";

export function MobileAccountFilter({
  options,
  selected,
}: {
  options: (FormSelectOption & { href: string })[];
  selected: string;
}) {
  const router = useRouter();
  return (
    <div className="grid min-w-0 grid-cols-1 gap-1 md:hidden">
      <label htmlFor="movement-account-filter" className="text-muted-foreground text-xs">
        Cuenta o tarjeta
      </label>
      <FormSelect
        id="movement-account-filter"
        name="account"
        options={options}
        placeholder="Todas las cuentas y tarjetas"
        value={selected}
        onValueChange={(value) => {
          const option = options.find((item) => item.value === value);
          if (option) router.push(option.href, { scroll: false });
        }}
      />
    </div>
  );
}
