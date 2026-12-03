import { Router } from "express";
import { HttpError } from "../middleware/errors.js";
import { refreshDemoData } from "../services/demo-data.js";

const router = Router();

router.get("/cron/refresh-demo", async (req, res) => {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.authorization !== `Bearer ${secret}`) {
    throw new HttpError(401, "Not allowed");
  }
  res.json(await refreshDemoData());
});

export default router;
