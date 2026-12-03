import { randomBytes } from "node:crypto";

export function newCertificateCode() {
  const hex = randomBytes(6).toString("hex").toUpperCase();
  return `UTH-${hex.slice(0, 4)}-${hex.slice(4, 8)}-${hex.slice(8)}`;
}
