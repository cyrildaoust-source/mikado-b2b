import { useEffect, useRef, useState } from "react";

export function usePostalCities(
  country: string,
  postalCode: string,
  onCities?: (cities: string[]) => void,
  onPending?: (pending: boolean) => void,
) {
  const [cities, setCities] = useState<string[]>([]);
  const [checked, setChecked] = useState("");
  const callback = useRef(onCities);
  callback.current = onCities;
  const code = postalCode.trim();
  useEffect(() => {
    if (country !== "BE" || !/^\d{4}$/.test(code)) {
      onPending?.(false);
      setCities([]);
      // Retour à la Belgique : le code n'est plus « vérifié » tant que la
      // réponse n'est pas revenue. Avant, « n'existe pas en Belgique »
      // clignotait et poussait le formulaire (14/12/2026).
      setChecked("");
      return;
    }
    const ctl = new AbortController();
    onPending?.(true);
    fetch(`/app/code-postal?cp=${code}`, { signal: ctl.signal })
      .then((r) => r.json())
      .then((d: { cities: string[] }) => {
        if (ctl.signal.aborted) return;
        setCities(d.cities);
        setChecked(code);
        callback.current?.(d.cities);
      })
      .catch(() => {})
      .finally(() => {
        if (!ctl.signal.aborted) onPending?.(false);
      });
    return () => ctl.abort();
  }, [code, country, onPending]);
  const unknown =
    country === "BE" && /^\d{4}$/.test(code) && checked === code && cities.length === 0;
  return { cities, unknown };
}
