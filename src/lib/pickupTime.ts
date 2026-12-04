export const PICKUP_TIME_ZONE = "Asia/Karachi";

export const formatPickupTime = (value: string | Date, includeDate = false) => {
  const date = value instanceof Date
    ? value
    : /T.*(?:Z|[+-]\d{2}:\d{2})$/i.test(value)
      ? new Date(value)
      : null;
  if (!date || !Number.isFinite(date.getTime())) return "To be confirmed";

  const options: Intl.DateTimeFormatOptions = includeDate
    ? {
      year: "numeric",
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
      timeZone: PICKUP_TIME_ZONE,
    }
    : { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: PICKUP_TIME_ZONE };

  return new Intl.DateTimeFormat("en-US", options).format(date);
};
