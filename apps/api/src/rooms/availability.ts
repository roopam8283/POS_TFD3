import type { RoomStatus } from "@pos/db";

export type AvailabilityBadge = "available" | "few_left" | "fully_booked";

export type AvailabilityRoom = {
  isActive: boolean;
  status: RoomStatus;
  hasActiveStay: boolean;
};

/** A room is free tonight when it is active, vacant, and has no in-house stay. */
export function isRoomFreeTonight(room: AvailabilityRoom): boolean {
  return room.isActive && room.status === "vacant" && !room.hasActiveStay;
}

export function countFreeTonight(rooms: AvailabilityRoom[]): number {
  return rooms.filter(isRoomFreeTonight).length;
}

export function availabilityBadge(freeCount: number): AvailabilityBadge {
  if (freeCount <= 0) {
    return "fully_booked";
  }
  if (freeCount <= 2) {
    return "few_left";
  }
  return "available";
}

export function tariffRangePaise(tariffs: number[]): {
  minPaise: number;
  maxPaise: number;
} | null {
  if (tariffs.length === 0) {
    return null;
  }
  return {
    minPaise: Math.min(...tariffs),
    maxPaise: Math.max(...tariffs),
  };
}
