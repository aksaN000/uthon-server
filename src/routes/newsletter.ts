import { Router } from "express";
import { collections } from "../db.js";
import { subscribeSchema } from "../validation.js";

const router = Router();

router.post("/newsletter", async (req, res) => {
  const { email, district } = subscribeSchema.parse(req.body);
  const { subscribers } = await collections();
  try {
    await subscribers.insertOne({ email, district: district ?? null, createdAt: new Date() });
  } catch (error) {
    if ((error as { code?: number }).code === 11000) {
      res.json({ subscribed: true, alreadySubscribed: true, message: "You're already on the list" });
      return;
    }
    throw error;
  }
  res.status(201).json({
    subscribed: true,
    alreadySubscribed: false,
    message: district ? `You're on the list for ${district}` : "You're on the list",
  });
});

export default router;
