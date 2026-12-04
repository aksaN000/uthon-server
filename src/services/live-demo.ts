import { collections } from "../db.js";
import type { UserInfo } from "../types.js";

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const DHAKA_OFFSET = 6 * HOUR;
const CHECK_EVERY = MINUTE;

export function liveStart(now = Date.now()) {
  const startOfDhakaDay = Math.floor((now + DHAKA_OFFSET) / DAY) * DAY - DHAKA_OFFSET;
  const start = Math.max(now - 30 * MINUTE, startOfDhakaDay);
  return new Date(Math.floor(start / (5 * MINUTE)) * 5 * MINUTE);
}

let lastCheck = 0;

export async function keepLiveDemoRunning(demoVolunteer: () => Promise<UserInfo | null>) {
  const now = Date.now();
  if (now - lastCheck < CHECK_EVERY) return;
  lastCheck = now;

  const { events, participants } = await collections();
  const event = await events.findOne({ liveDemo: true });
  if (!event) return;
  const start = event.eventDate.getTime();
  if (start <= now && now < start + event.durationHours * HOUR) return;

  const next = liveStart(now);
  const claimed = await events.updateOne(
    { _id: event._id, eventDate: event.eventDate },
    { $set: { eventDate: next, report: null, organizerCertificate: null, updatedAt: new Date(now) } },
  );
  if (claimed.modifiedCount !== 1) return;

  await participants.updateMany(
    { eventId: event._id },
    { $set: { attended: false, checkedInAt: null, certificateCode: null } },
  );
  await participants.updateMany(
    { eventId: event._id, status: "going", confirmedAt: null },
    { $set: { confirmedAt: new Date(now) } },
  );

  const volunteer = await demoVolunteer();
  if (volunteer) {
    await participants.updateOne(
      { eventId: event._id, "user.id": volunteer.id },
      {
        $set: { user: volunteer, status: "going", statusAt: new Date(now), confirmedAt: new Date(now) },
        $setOnInsert: { eventId: event._id, plan: { travel: "Rickshaw", leaveAt: "08:00" }, attended: false, checkedInAt: null, certificateCode: null, joinedAt: new Date(now), seed: true },
      },
      { upsert: true },
    );
  }

  const [going, waitlisted] = await Promise.all([
    participants.countDocuments({ eventId: event._id, status: "going" }),
    participants.countDocuments({ eventId: event._id, status: "waitlisted" }),
  ]);
  await events.updateOne({ _id: event._id }, { $set: { counts: { going, waitlisted, attended: 0 } } });
}
