import { useEffect, useRef, useState } from "react";

/**
 * Communes d'un code postal belge (liste bpost, sans Google). `unknown` ne
 * vaut vrai qu'une fois la réponse arrivée : un code en cours de frappe n'est
 * pas signalé. `onCities` reçoit la liste à chaque nouveau code.
 */
export function usePostalCities(
  country: string,
  postalCode: string,
  onCities?: (cities: string[]) => void,
) {
  const [cities, setCities] = useState<string[]>([]);
  const [checked, setChecked] = useState("");
  const callback = useRef(onCities);
  callback.current = onCities;
  const code = postalCode.trim();
  useEffect(() => {
    if (country !== "BE" || !/^\d{4}$/.test(code)) {
      setCities([]);
      return;
    }
    const ctl = new AbortController();
    fetch(`/app/code-postal?cp=${code}`, { signal: ctl.signal })
      .then((r) => r.json())
      .then((d: { cities: string[] }) => {
        setCities(d.cities);
        setChecked(code);
        callback.current?.(d.cities);
      })
      .catch(() => {});
    return () => ctl.abort();
  }, [code, country]);
  const unknown =
    country === "BE" && /^\d{4}$/.test(code) && checked === code && cities.length === 0;
  return { cities, unknown };
}
