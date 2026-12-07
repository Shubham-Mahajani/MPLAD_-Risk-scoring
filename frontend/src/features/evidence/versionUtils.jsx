import { Tag } from "../../shared/ui";
import { useTx } from "../../shared/tx";

export const ACCEPT = ".pdf,.png,.jpg,.jpeg,.xlsx,.csv,.txt";
export const MAX_BYTES = 10 * 1024 * 1024;
export const ALLOWED_EXT = ["pdf", "png", "jpg", "jpeg", "xlsx", "csv", "txt"];

export function formatBytes(n) {
  if (n === null || n === undefined || Number.isNaN(Number(n))) return "—";
  const v = Number(n);
  if (v < 1024) return `${v} B`;
  if (v < 1024 * 1024) return `${(v / 1024).toFixed(v < 10240 ? 1 : 0)} KB`;
  return `${(v / 1024 / 1024).toFixed(1)} MB`;
}

export const shortHash = (h) => (h ? `${h.slice(0, 8)}…${h.slice(-6)}` : "");

export async function sha256OfFile(file) {
  if (!globalThis.crypto?.subtle) return null;
  const buf = await file.arrayBuffer();
  const d = await crypto.subtle.digest("SHA-256", buf);
  return Array.from(new Uint8Array(d)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Download a blob endpoint; filename comes from Content-Disposition. */
export async function saveBlob(api, url, fallbackName, params) {
  let r;
  try {
    r = await api.get(url, { responseType: "blob", params });
  } catch (err) {
    const data = err?.response?.data;
    if (data instanceof Blob) {
      try { err.response.data = JSON.parse(await data.text()); } catch { /* keep original */ }
    }
    throw err;
  }
  const cd = r.headers["content-disposition"] || "";
  const name = decodeURIComponent((cd.match(/filename\*=UTF-8''([^;]+)/) || cd.match(/filename="([^"]+)"/) || [])[1] || fallbackName);
  const href = URL.createObjectURL(r.data);
  const a = document.createElement("a");
  a.href = href;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(href), 1000);
}

/** v3 chip, optional "Current" tag. */
export function VersionChip({ version, current = false, count, testId }) {
  const tx = useTx();
  const v = Number(version) || 1;
  return (
    <span className="ev-ver" data-testid={testId}>
      <span className="ev-chip" title={tx("evidence.version.label", "Version {n}", { n: v })}>v{v}</span>
      {current && <Tag tone="ok">{tx("evidence.version.current", "Current")}</Tag>}
      {count > 1 && <span className="small muted">{tx("evidence.version.count", "{n} versions", { n: count })}</span>}
    </span>
  );
}

export function VersionHeading() {
  const tx = useTx();
  return tx("evidence.version.label.short", "Version");
}
