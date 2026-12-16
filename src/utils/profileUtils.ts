export const OWNER_USERNAME = 'LILBIG4DEV';
export const PROFILE_STORAGE_KEY = 'studymath_player_profile_v1';
export const MAX_AVATAR_DATA_URL_LEN = 240_000; // ~180 KB binary image

export interface PlayerProfile {
  username: string;
  avatarUrl: string;
  isOwner: boolean;
}

/**
 * Allows virtually any user-chosen username while stripping invisible control
 * characters and keeping length bounded cleanly.
 */
export function sanitizeUsername(raw: unknown): string {
  return String(raw ?? '')
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .trim()
    .slice(0, 24);
}

/**
 * Returns true when the chosen username matches the owner handle (LILBIG4DEV).
 */
export function isOwnerUsername(raw: unknown): boolean {
  return sanitizeUsername(raw).toUpperCase() === OWNER_USERNAME;
}

/**
 * Strictly validates profile picture URLs:
 * - empty string (clear pfp)
 * - safe base64 PNG/JPEG/WebP/GIF data URL up to ~180 KB
 * - safe HTTPS URL (blocks javascript:, data:text/html, data:image/svg+xml, non-HTTPS)
 */
export function validateAvatarUrl(
  raw: unknown
): { ok: true; value: string } | { ok: false; error: string } {
  const val = String(raw ?? '').trim();
  if (!val) return { ok: true, value: '' };

  if (val.startsWith('data:')) {
    if (val.length > MAX_AVATAR_DATA_URL_LEN) {
      return {
        ok: false,
        error: 'Profile picture is too large. Please choose a smaller image.',
      };
    }
    if (!/^data:image\/(?:png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(val)) {
      return {
        ok: false,
        error: 'Profile picture must be a PNG, JPG, WebP, or GIF image.',
      };
    }
    return { ok: true, value: val };
  }

  if (val.length > 1000) {
    return { ok: false, error: 'Profile picture URL is too long.' };
  }

  let parsed: URL;
  try {
    parsed = new URL(val);
  } catch {
    return {
      ok: false,
      error: 'Profile picture must be a valid https:// URL or uploaded image.',
    };
  }

  if (parsed.protocol !== 'https:') {
    return { ok: false, error: 'Profile picture URL must use https://.' };
  }

  return { ok: true, value: parsed.toString() };
}

export function buildPlayerProfile(usernameRaw: unknown, avatarRaw: unknown): PlayerProfile {
  const username = sanitizeUsername(usernameRaw);
  const avatarCheck = validateAvatarUrl(avatarRaw);
  const avatarUrl = avatarCheck.ok ? avatarCheck.value : '';
  return {
    username,
    avatarUrl,
    isOwner: isOwnerUsername(username),
  };
}
