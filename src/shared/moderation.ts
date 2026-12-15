// Shared moderation utilities for character names and in-game chat

const SAFE_THAI_EXCEPTIONS = [
  'หีบ',
  'หีด',
  'หีน',
];

// Explicit Thai & English profanity patterns (case-insensitive for Latin)
// Handles optional separators like ".", "-", "_", spaces between characters.
const THAI_PROFANITY_PATTERNS: ReadonlyArray<RegExp> = [
  // ควย and obfuscations (ค.ว.ย, ค ว ย, ควE, etc.)
  /ค[\s._\-*•~`'"]*ว[\s._\-*•~`'"]*ย/gi,
  /คว[ยe3]/gi,
  // หำ (with standalone/non-misleading context; legitimate words like ทำ/ขำ/ห้าม use different letters)
  /ห[\s._\-*•~`'"]*ำ/gi,
  // หี (avoid matching legitimate words like หีบ via lookahead)
  /ห[\s._\-*•~`'"]+ี/gi,
  /หี(?!บ|ด|น)/gi,
  // เย็ด and variants (เย็ด, เยด, เย๊ด, เ.ย็.ด)
  /เ[\s._\-*•~`'"]*ย[\s._\-*•~`'"]*็?[\s._\-*•~`'"]*ด/gi,
  /เย๊ด/gi,
  // Other common strong Thai profanity
  /เหี้ย|เ[\s._\-*]*หี[\s._\-*]*้?ย/gi,
  /เชี่ย/gi,
  /สัส|สัด(?!ส่วน|ว์)/gi,
  /พ่อง/gi,
  /กระดอ/gi,
  /แตด/gi,
  /เงี่ยน/gi,
  /กะหรี่/gi,
  /อีดอก/gi,
  /อีสัตว์|ไอ้สัตว์/gi,
];

const LATIN_PROFANITY_PATTERNS: ReadonlyArray<RegExp> = [
  /\bf[\s._\-*]*u[\s._\-*]*c[\s._\-*]*k(?:er|ing|ed|s)?\b/gi,
  /\bs[\s._\-*]*h[\s._\-*]*i[\s._\-*]*t(?:ty|s)?\b/gi,
  /\bb[\s._\-*]*i[\s._\-*]*t[\s._\-*]*c[\s._\-*]*h(?:es)?\b/gi,
  /\bd[\s._\-*]*i[\s._\-*]*c[\s._\-*]*k(?:head|s)?\b/gi,
  /\bc[\s._\-*]*o[\s._\-*]*c[\s._\-*]*k(?:sucker)?\b/gi,
  /\bp[\s._\-*]*u[\s._\-*]*s[\s._\-*]*s[\s._\-*]*y\b/gi,
  /\bc[\s._\-*]*u[\s._\-*]*n[\s._\-*]*t\b/gi,
  /\ba[\s._\-*]*s[\s._\-*]*s[\s._\-*]*h[\s._\-*]*o[\s._\-*]*l[\s._\-*]*e\b/gi,
  /\bmotherfucker\b/gi,
  /\bwhore\b/gi,
  /\bslut\b/gi,
];

const GM_NAME_PATTERNS: ReadonlyArray<RegExp> = [
  /\bgm\b/i,
  /^gm/i,
  /gm$/i,
  /[^a-z]gm/i,
  /gm[^a-z]/i,
  /g[\s._\-*•~`'"]+m/i,
  /จี[\s._\-*•~`'"]*เอ็?ม/i,
];

function containsPattern(text: string, patterns: ReadonlyArray<RegExp>): boolean {
  for (const re of patterns) {
    re.lastIndex = 0;
    if (re.test(text)) return true;
  }
  return false;
}

export function containsForbiddenGmName(name: string): boolean {
  const trimmed = name.trim();
  if (!trimmed) return false;
  return containsPattern(trimmed, GM_NAME_PATTERNS);
}

export function containsProfanity(text: string): boolean {
  const normalized = text.trim();
  if (!normalized) return false;
  // Temporarily mask safe Thai whitelist words before testing
  let checkText = normalized;
  for (const safeWord of SAFE_THAI_EXCEPTIONS) {
    checkText = checkText.split(safeWord).join(' ');
  }
  return (
    containsPattern(checkText, THAI_PROFANITY_PATTERNS) ||
    containsPattern(checkText, LATIN_PROFANITY_PATTERNS)
  );
}

export const SUPER_GM_EMAIL = 'sova2519@gmail.com';

export function isSuperGmEmail(email?: string | null): boolean {
  return (email ?? '').trim().toLowerCase() === SUPER_GM_EMAIL;
}

export type NameValidationResult =
  | { ok: true; cleanName: string }
  | { ok: false; reason: string };

export function validateCharacterName(
  rawName: string,
  options?: { minLength?: number; maxLength?: number; allowGm?: boolean },
): NameValidationResult {
  const minLength = options?.minLength ?? 2;
  const maxLength = options?.maxLength ?? 24;
  const allowGm = Boolean(options?.allowGm);
  const cleanName = rawName.replace(/\s+/g, ' ').trim();

  if (cleanName.length < minLength) {
    return {
      ok: false,
      reason: `กรุณาตั้งชื่อตัวละครอย่างน้อย ${minLength} ตัวอักษร`,
    };
  }
  if (cleanName.length > maxLength) {
    return {
      ok: false,
      reason: `ชื่อตัวละครต้องไม่เกิน ${maxLength} ตัวอักษร`,
    };
  }
  if (!allowGm && containsForbiddenGmName(cleanName)) {
    return {
      ok: false,
      reason: 'ห้ามตั้งชื่อที่มีคำว่า GM หรือแอบอ้างเป็นทีมงาน',
    };
  }
  if (containsProfanity(cleanName)) {
    return {
      ok: false,
      reason: 'ห้ามใช้คำหยาบคายหรือคำไม่เหมาะสมในการตั้งชื่อตัวละคร',
    };
  }
  return { ok: true, cleanName };
}

export function sanitizeSafeCharacterName(
  rawName: string | null | undefined,
  fallback = 'อัศวินแห่งเอเธอร์',
  maxLength = 48,
  options?: { allowGm?: boolean },
): string {
  const allowGm = Boolean(options?.allowGm);
  const trimmed = (rawName ?? '').replace(/\s+/g, ' ').trim().slice(0, maxLength);
  if (!trimmed) return fallback;
  if ((!allowGm && containsForbiddenGmName(trimmed)) || containsProfanity(trimmed)) {
    return fallback;
  }
  return trimmed;
}

export function censorChatMessage(rawText: string): string {
  if (!rawText) return '';
  let out = rawText;

  // Preserve safe Thai words (e.g. หีบ) using placeholders
  const placeholders: string[] = [];
  for (let i = 0; i < SAFE_THAI_EXCEPTIONS.length; i++) {
    const word = SAFE_THAI_EXCEPTIONS[i];
    if (out.includes(word)) {
      const token = `\uE000SAFE${i}\uE001`;
      placeholders.push(word);
      out = out.split(word).join(token);
    } else {
      placeholders.push('');
    }
  }

  for (const re of THAI_PROFANITY_PATTERNS) {
    re.lastIndex = 0;
    out = out.replace(re, 'xxx');
  }
  for (const re of LATIN_PROFANITY_PATTERNS) {
    re.lastIndex = 0;
    out = out.replace(re, 'xxx');
  }

  // Collapse repeated adjacent xxx tokens cleanly if someone mashed words together
  for (let i = 0; i < SAFE_THAI_EXCEPTIONS.length; i++) {
    if (placeholders[i]) {
      const token = `\uE000SAFE${i}\uE001`;
      out = out.split(token).join(placeholders[i]);
    }
  }
  return out;
}
