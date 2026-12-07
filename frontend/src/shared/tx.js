// Translation helper with an English fallback, for NEW features whose keys are not in app/locales yet.
//   const tx = useTx();  tx("verify.title", "Verify progress")  ->  t("verify.title") when the key exists, else the English.
// Supports {vars}: tx("verify.age", "{n} days", { n: 3 }). The i18n pass later moves every key into app/locales/{en,hi}.js;
// this helper keeps working unchanged afterwards (it only falls back when t() returns the key itself).
import { useCallback } from "react";
import { useLang } from "../app/lang";

function fill(str, vars) {
  return vars ? String(str).replace(/\{(\w+)\}/g, (_, k) => (vars[k] !== undefined && vars[k] !== null ? String(vars[k]) : `{${k}}`)) : str;
}

export function useTx() {
  const { t, lang } = useLang();
  return useCallback((key, fallback, vars) => {
    const v = t(key, vars);
    return v === key || v == null ? fill(fallback, vars) : v;
  }, [t, lang]);
}
