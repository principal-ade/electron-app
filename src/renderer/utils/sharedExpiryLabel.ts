/**
 * Expiry wording for anything shared through the topic-share service. Kept
 * free of UI imports so list rows can use it without loading a viewer.
 */

/** "Expires in N days" / "Kept indefinitely", from an ISO timestamp. */
export function sharedTopicExpiryLabel(
  expiresAt: string | null,
  now: number = Date.now(),
): string {
  if (!expiresAt) return 'Kept indefinitely';
  const ms = Date.parse(expiresAt) - now;
  if (!Number.isFinite(ms)) return '';
  if (ms <= 0) return 'Expired';
  const days = Math.ceil(ms / 86_400_000);
  return days <= 1 ? 'Expires within a day' : `Expires in ${days} days`;
}
