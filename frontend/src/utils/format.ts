export function formatDuration(
  value: number | null
): string {
  if (value === null) {
    return "—";
  }

  const seconds = Math.floor(value);

  const hours = Math.floor(seconds / 3600);

  const minutes = Math.floor((seconds % 3600) / 60);

  const remaining = seconds % 60;

  const time = [
    String(minutes).padStart(2, "0"),
    String(remaining).padStart(2, "0"),
  ].join(":");

  return hours > 0 ? `${hours}:${time}` : time;
}

export function formatDate(value: string): string {
  return new Date(value).toLocaleString("en-IN", {
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  });
}