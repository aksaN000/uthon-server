import type { ObjectId } from "mongodb";

export const EVENT_TYPES = [
  "Cleanup",
  "Plantation",
  "Donation",
  "Blood Drive",
  "Food Distribution",
  "Education",
  "Health Camp",
  "Relief",
] as const;

export type EventType = (typeof EVENT_TYPES)[number];

export type UserInfo = {
  name: string;
  email: string;
  image?: string | null;
};

export type EventDoc = {
  _id?: ObjectId;
  title: string;
  description: string;
  type: EventType;
  thumbnail: string;
  location: { area: string; city: string };
  eventDate: Date;
  capacity?: number | null;
  organizer: UserInfo;
  participantsCount: number;
  createdAt: Date;
  updatedAt: Date;
};

export type ParticipantDoc = {
  _id?: ObjectId;
  eventId: ObjectId;
  user: UserInfo;
  joinedAt: Date;
};
