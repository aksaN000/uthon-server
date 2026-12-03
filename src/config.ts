export function clientOrigins() {
  return (process.env.CLIENT_URL ?? "http://localhost:3000")
    .split(",")
    .map((origin) => origin.trim().replace(/\/$/, ""))
    .filter(Boolean);
}

export function clientUrl() {
  return clientOrigins()[0];
}
