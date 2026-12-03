import type { ObjectId } from "mongodb";
import { collections } from "../db.js";
import type { EventDoc } from "../types.js";

const HOUR = 60 * 60 * 1000;
export const CONFIRM_WINDOW_HOURS = 48;
export const RELEASE_BEFORE_HOURS = 24;

const seatAvailable = {
  $or: [{ capacity: null }, { $expr: { $lt: ["$counts.going", "$capacity"] } }],
};

export async function takeSeat(eventId: ObjectId) {
  const { events } = await collections();
  const result = await events.updateOne({ _id: eventId, ...seatAvailable }, { $inc: { "counts.going": 1 } });
  return result.modifiedCount === 1;
}

export async function promoteWaitlist(eventId: ObjectId) {
  const { events, participants } = await collections();

  while (await takeSeat(eventId)) {
    const next = await participants.findOneAndUpdate(
      { eventId, status: "waitlisted" },
      { $set: { status: "going", statusAt: new Date(), confirmedAt: null } },
      { sort: { joinedAt: 1 } },
    );

    if (!next) {
      await events.updateOne({ _id: eventId }, { $inc: { "counts.going": -1 } });
      return;
    }

    await events.updateOne({ _id: eventId }, { $inc: { "counts.waitlisted": -1 } });
  }
}

export function confirmWindow(event: Pick<EventDoc, "eventDate">) {
  const start = event.eventDate.getTime();
  return {
    opensAt: new Date(start - CONFIRM_WINDOW_HOURS * HOUR),
    releaseAt: new Date(start - RELEASE_BEFORE_HOURS * HOUR),
  };
}

export async function releaseUnconfirmed(event: EventDoc) {
  const now = Date.now();
  const { releaseAt } = confirmWindow(event);
  if (now < releaseAt.getTime() || now >= event.eventDate.getTime()) return;

  const { events, participants } = await collections();
  const stale = await participants
    .find({ eventId: event._id!, status: "going", confirmedAt: null, statusAt: { $lt: releaseAt } })
    .project<{ _id: ObjectId }>({ _id: 1 })
    .toArray();

  for (const { _id } of stale) {
    const released = await participants.updateOne(
      { _id, status: "going" },
      { $set: { status: "released", statusAt: new Date() } },
    );
    if (released.modifiedCount === 1) {
      await events.updateOne({ _id: event._id }, { $inc: { "counts.going": -1 } });
    }
  }

  if (stale.length > 0) await promoteWaitlist(event._id!);
}
