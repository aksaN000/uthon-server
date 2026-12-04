import "dotenv/config";
import cors from "cors";
import express from "express";
import { clientOrigins } from "./config.js";
import { errorHandler, notFound } from "./middleware/errors.js";
import attendanceRouter from "./routes/attendance.js";
import coverageRouter from "./routes/coverage.js";
import cronRouter from "./routes/cron.js";
import eventsRouter from "./routes/events.js";
import newsletterRouter from "./routes/newsletter.js";
import participationRouter from "./routes/participation.js";
import statsRouter from "./routes/stats.js";
import { findDemoUser } from "./services/demo-data.js";
import { keepLiveDemoRunning } from "./services/live-demo.js";

const app = express();

app.use(cors({ origin: clientOrigins() }));
app.use(express.json({ limit: "100kb" }));

app.use(async (_req, _res, next) => {
  try {
    await keepLiveDemoRunning(() => findDemoUser("demo.volunteer@uthon.app", "Nusrat Jahan"));
  } catch (error) {
    console.error("Could not refresh the live demo event", error);
  }
  next();
});

app.get("/", (_req, res) => {
  res.json({ name: "Uthon API", status: "running" });
});

app.use(coverageRouter);
app.use("/events", eventsRouter);
app.use(participationRouter);
app.use(attendanceRouter);
app.use(statsRouter);
app.use(newsletterRouter);
app.use(cronRouter);

app.use(notFound);
app.use(errorHandler);

if (!process.env.VERCEL) {
  const port = Number(process.env.PORT ?? 5000);
  app.listen(port, () => console.log(`Uthon API running on http://localhost:${port}`));
}

export default app;
