import { Router } from "express";
import { collections } from "../db.js";

const router = Router();

router.get("/stats", async (_req, res) => {
  const { events, participants } = await collections();
  const [totalEvents, upcomingEvents, volunteers, cities] = await Promise.all([
    events.countDocuments(),
    events.countDocuments({ eventDate: { $gte: new Date() } }),
    participants.distinct("user.email"),
    events.distinct("location.city"),
  ]);

  res.json({
    totalEvents,
    upcomingEvents,
    volunteers: volunteers.length,
    cities: cities.length,
  });
});

export default router;
