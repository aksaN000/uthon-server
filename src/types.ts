import type { ObjectId } from "mongodb";

export const EVENT_TYPES = [
  "Winter Clothes",
  "Food Distribution",
  "Flood Relief",
  "Cleanup",
  "Plantation",
  "Health Camp",
  "Education",
  "Blood Donation Camp",
  "Other",
] as const;

export const TRAVEL_MODES = ["Walking", "Rickshaw", "Bus", "CNG", "Car", "Motorbike", "Bicycle"] as const;

export type EventType = (typeof EVENT_TYPES)[number];

export type UserInfo = {
  id: string;
  name: string;
  email: string;
  image?: string | null;
};

export type GeoPoint = { type: "Point"; coordinates: [number, number] };

export type EventReport = {
  itemsDistributed: { item: string; quantity: number }[];
  peopleReached: number;
  volunteersPresent: number;
  notes: string;
  photos: string[];
  photoConsent: boolean;
  submittedAt: Date;
};

export type PhotoCredit = {
  author: string;
  license: string;
  source: string;
};

export type EventDoc = {
  _id?: ObjectId;
  title: string;
  description: string;
  type: EventType;
  customType?: string | null;
  thumbnail: string;
  location: {
    division: string;
    district: string;
    area: string;
    meetingPoint: string;
    geo: GeoPoint;
  };
  eventDate: Date;
  durationHours: number;
  capacity: number | null;
  itemsToBring: string[];
  organizer: UserInfo;
  counts: { going: number; waitlisted: number; attended: number };
  report: EventReport | null;
  photoCredits?: PhotoCredit[];
  organizerCertificate?: string | null;
  liveDemo?: boolean;
  createdAt: Date;
  updatedAt: Date;
  seed?: boolean;
};

export type SubscriberDoc = {
  email: string;
  district: string | null;
  createdAt: Date;
};

export type ParticipantStatus = "going" | "waitlisted" | "cancelled" | "released";

export type ParticipantDoc = {
  _id?: ObjectId;
  eventId: ObjectId;
  user: UserInfo;
  status: ParticipantStatus;
  plan: { travel: string; leaveAt: string };
  statusAt: Date;
  confirmedAt: Date | null;
  checkedInAt: Date | null;
  attended: boolean;
  certificateCode: string | null;
  joinedAt: Date;
};
