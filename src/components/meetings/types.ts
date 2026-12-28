import type { BookingFormat, MeetingFormat, WindowState } from "@/utils/meetings";

export type DayInfo = {
  id: string;
  schoolId: string;
  title: string;
  description: string;
  date: string;
  dateLabel: string;
  startTime: string;
  endTime: string;
  slotMinutes: number;
  gapMinutes: number;
  format: MeetingFormat;
  location: string;
  onlineLink: string;
  classes: string[];
  teacherMode: "all" | "chosen";
  teachers: string[];
  bookingOpensAt: string;
  bookingClosesAt: string;
  opensLabel: string;
  closesLabel: string;
  status: "draft" | "published" | "cancelled";
  state: WindowState;
  over: boolean;
  timeZone: string;
};

export type SlotState = "free" | "taken" | "blocked" | "yours" | "busy";

export type ChildView = {
  id: string;
  name: string;
  className: string;
  hasParent: boolean;
  teachers: {
    id: string;
    name: string;
    roles: string[];
    away: boolean;
    booking: { id: string; time: string; end: string; startsAt: string; endsAt: string; format: BookingFormat; note: string; where: string } | null;
    slots: { time: string; end: string; state: SlotState }[];
  }[];
};

export type BookingRow = {
  id: string;
  time: string;
  end: string;
  teacherId: string;
  teacher: string;
  studentId: string;
  student: string;
  className: string;
  parent: string;
  format: BookingFormat;
  note: string;
  byStaff: boolean;
  startsAt: string;
  endsAt: string;
  where: string;
};

export type Option = { id: string; name: string };
