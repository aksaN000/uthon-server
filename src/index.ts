import "dotenv/config";
import cors from "cors";
import express from "express";
import { errorHandler, notFound } from "./middleware/errors.js";
import eventsRouter from "./routes/events.js";
import participationRouter from "./routes/participation.js";
import statsRouter from "./routes/stats.js";

const app = express();

const allowedOrigins = (process.env.CLIENT_URL ?? "http://localhost:3000")
  .split(",")
  .map((origin) => origin.trim());

app.use(cors({ origin: allowedOrigins }));
app.use(express.json({ limit: "100kb" }));

app.get("/", (_req, res) => {
  res.json({ name: "Ekota API", status: "running" });
});

app.use("/events", eventsRouter);
app.use(participationRouter);
app.use(statsRouter);

app.use(notFound);
app.use(errorHandler);

if (!process.env.VERCEL) {
  const port = Number(process.env.PORT ?? 5000);
  app.listen(port, () => console.log(`Ekota API running on http://localhost:${port}`));
}

export default app;
