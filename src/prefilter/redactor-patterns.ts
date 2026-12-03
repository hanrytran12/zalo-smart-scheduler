export const JWT_RE =
  /(?<![A-Za-z0-9_-])eyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}(?![A-Za-z0-9_-])/g;

export const BEARER_RE = /\bBearer\s+[A-Za-z0-9._~+/=-]{8,}(?![A-Za-z0-9._~+/=-])/gi;

export const PROVIDER_TOKEN_RE =
  /(?<![A-Za-z0-9_-])(?:AIza[0-9A-Za-z_-]{20,}|ya29\.[0-9A-Za-z._-]{10,}|sk-[0-9A-Za-z_-]{16,}|gh[pousr]_[0-9A-Za-z]{20,}|xox[baprs]-[0-9A-Za-z-]{10,})(?![A-Za-z0-9_-])/g;

const VERBAL_WORD = "(?:là|la|is)(?![\\p{L}\\p{N}_])";
const SEP = `(?:(?:\\s+${VERBAL_WORD})?\\s*[:=]|\\s+${VERBAL_WORD}(?!\\s*[:=]))\\s*`;
const PUNCT_SEP = `(?:\\s+${VERBAL_WORD})?\\s*[:=]\\s*`;
const VERBAL_ONLY_SEP = `\\s+${VERBAL_WORD}(?!\\s*[:=])\\s+`;

// Allow alphanumeric/hyphenated qualifiers while never matching HH:MM clock hours or YYYY-MM-DDT ISO prefixes.
const QUAL_WORD = `(?!${VERBAL_WORD})(?!\\d{4}-\\d{2}-\\d{2}T)(?!(?:[01]?\\d|2[0-3]):[0-5]\\d(?::[0-5]\\d)?(?:am|pm)?(?![A-Za-z0-9]))[\\p{L}\\p{N}][\\p{L}\\p{N}-]{0,19}`;
const GEN_QUAL_4 = `(?:\\s+${QUAL_WORD}){0,4}`;
const GEN_QUAL_3 = `(?:\\s+${QUAL_WORD}){0,3}`;

const DIRECT_CRED_QUAL =
  "(?:\\s+(?:wi-?fi|gmail|e-?mail|zalo|facebook|fb|vpn|admin|db|app|tk|tài\\s+khoản|tai\\s+khoan|ngân\\s+hàng|ngan\\s+hang|đăng\\s+nhập|dang\\s+nhap|máy|may|thẻ|the|mới|moi|cũ|cu)){0,2}";

const NOT_NON_SECRET =
  "(?!\\[REDACTED|\\d{1,2}(?:[hg]\\d{0,2}|:[0-5]\\d|am|pm)(?![A-Za-z0-9])|\\d+(?:[.,]\\d+)?(?:k|tr|m|đ|d|vnd|usd|%)(?![A-Za-z0-9])|\\d{1,2}[/-]\\d{1,2}(?:[/-]\\d{2,4})?(?![A-Za-z0-9]))";

const TOKEN_END_GUARD = "(?![^\\s\"',;:=)\\]}])(?!\\s*[:=])";
const SKIP_LABELED_LONG = `(?!(?:\\s+[\\p{L}\\p{N}-]{1,20}){0,4}\\s*(?:[:=]|${VERBAL_WORD}|\\[REDACTED))`;
const SKIP_LABELED_SHORT = `(?!(?:\\s+[\\p{L}\\p{N}-]{1,20}){0,3}\\s*(?:[:=]|${VERBAL_WORD}|\\[REDACTED))`;

export const EXPLICIT_TOKEN_RE = new RegExp(
  `(^|[^\\p{L}\\p{N}_])((?:api[\\s_-]?key|access[\\s_-]?token|refresh[\\s_-]?token|client[\\s_-]?secret|auth[\\s_-]?token|secret[\\s_-]?key|token)${GEN_QUAL_4}${SEP})(["']?(?!\\[REDACTED)[^\\s"',;)\\]}]{4,128}["']?)`,
  "giu"
);

export const CREDENTIAL_LONG_SEP_RE = new RegExp(
  `(^|[^\\p{L}\\p{N}_])((?:mật\\s+khẩu|mat\\s+khau|password|passwd|mã\\s+pin|ma\\s+pin)${GEN_QUAL_4}${SEP})(["']?(?!\\[REDACTED)[^\\s"',;)\\]}]{1,64}["']?)`,
  "giu"
);

// Arbitrary qualifiers (up to 3 words) on ambiguous short keywords (pass/mk/pin) require explicit ':' or '='.
export const CREDENTIAL_SHORT_PUNCT_SEP_RE = new RegExp(
  `(^|[^\\p{L}\\p{N}_])((?:pass|mk|pin)${GEN_QUAL_3}${PUNCT_SEP})(["']?(?!\\[REDACTED)[^\\s"',;)\\]}]{1,64}["']?)`,
  "giu"
);

// Verbal 'là'/'la'/'is' without ':'/'=' on mk/pass only accepts explicit credential qualifiers + secret-like values.
export const CREDENTIAL_SHORT_VERBAL_SEP_RE = new RegExp(
  `(^|[^\\p{L}\\p{N}_])((?:pass|mk)${DIRECT_CRED_QUAL}${VERBAL_ONLY_SEP})(["']?${NOT_NON_SECRET}(?=\\S*[\\d@$!%*#?&])[A-Za-z0-9._@$!%*#?&-]{3,64}["']?)${TOKEN_END_GUARD}`,
  "giu"
);

export const PIN_VERBAL_SEP_RE = new RegExp(
  `(^|[^\\p{L}\\p{N}_])(pin${DIRECT_CRED_QUAL}${VERBAL_ONLY_SEP})(\\d{4,8})(?![\\p{L}\\d%])`,
  "giu"
);

export const CREDENTIAL_DIRECT_RE = new RegExp(
  `(^|[^\\p{L}\\p{N}_])((?:mật\\s+khẩu|mat\\s+khau|password|passwd|mã\\s+pin|ma\\s+pin)${SKIP_LABELED_LONG}${GEN_QUAL_3}\\s+)(["']?${NOT_NON_SECRET}(?!${VERBAL_WORD})(?=\\S*[\\d@$!%*#?&])[A-Za-z0-9._@$!%*#?&-]{3,64}["']?)${TOKEN_END_GUARD}`,
  "giu"
);

export const CREDENTIAL_DIRECT_QUAL_RE = new RegExp(
  `(^|[^\\p{L}\\p{N}_])((?:mật\\s+khẩu|mat\\s+khau|password|passwd)${SKIP_LABELED_LONG}${DIRECT_CRED_QUAL}\\s+)(["']?${NOT_NON_SECRET}(?!(?:là|la|is|của|cua|mới|moi|cũ|cu|wi-?fi|gmail|e-?mail|zalo|ngân|ngan|tài|tai|đăng|dang)(?![\\p{L}\\p{N}_]))[^\\s"',;:=)\\]}]{3,64}["']?)${TOKEN_END_GUARD}`,
  "giu"
);

export const SHORT_CRED_DIRECT_RE = new RegExp(
  `(^|[^\\p{L}\\p{N}_])((?:mk|pass)${SKIP_LABELED_SHORT}${DIRECT_CRED_QUAL}\\s+)(["']?${NOT_NON_SECRET}(?!${VERBAL_WORD})(?=\\S*[\\d@$!%*#?&])[A-Za-z0-9._@$!%*#?&-]{3,64}["']?)${TOKEN_END_GUARD}`,
  "giu"
);

export const PIN_DIRECT_RE = new RegExp(
  `(^|[^\\p{L}\\p{N}_])((?:mã\\s+pin|ma\\s+pin|pin)${SKIP_LABELED_SHORT}${DIRECT_CRED_QUAL}\\s+)(\\d{4,8})(?![\\p{L}\\d%])`,
  "giu"
);

export const CREDENTIAL_PATTERNS: readonly RegExp[] = [
  CREDENTIAL_LONG_SEP_RE,
  CREDENTIAL_SHORT_PUNCT_SEP_RE,
  CREDENTIAL_SHORT_VERBAL_SEP_RE,
  PIN_VERBAL_SEP_RE,
  CREDENTIAL_DIRECT_RE,
  CREDENTIAL_DIRECT_QUAL_RE,
  SHORT_CRED_DIRECT_RE,
  PIN_DIRECT_RE
];

const OTP_DIGITS = "(?:\\d{4,8}|\\d{3}[ -]\\d{3})(?!\\d)";

export const OTP_FORWARD_RE = new RegExp(
  `(^|[^\\p{L}\\p{N}_])((?:mã\\s+otp|ma\\s+otp|otp|mã\\s+xác\\s+nhận|ma\\s+xac\\s+nhan|mã\\s+xác\\s+thực|ma\\s+xac\\s+thuc|mã\\s+đăng\\s+nhập|ma\\s+dang\\s+nhap|verification\\s+code|verify\\s+code|passcode)${GEN_QUAL_4}(?:${SEP}|\\s+))(${OTP_DIGITS})`,
  "giu"
);

export const OTP_REVERSE_RE = new RegExp(
  `(^|[^\\p{L}\\p{N}_])(${OTP_DIGITS})(\\s+(?:là|la|is)(?:\\s+(?:mã|ma|your))?\\s+(?:otp|xác\\s+nhận|xac\\s+nhan|xác\\s+thực|xac\\s+thuc|verification\\s+code|passcode)(?![\\p{L}\\p{N}_]))`,
  "giu"
);

export const CONTIGUOUS_ACCOUNT_RE = /(?<![\dA-Za-z_])\d{9,19}(?![\dA-Za-z_])/g;

export const SPACE_GROUPED_ACCOUNT_RE =
  /(?<![\dA-Za-z_])(?<!\d[:/.-])\d{2,6}(?![\dA-Za-z_]|[:/.-]\d)(?: +\d{2,6}(?![\dA-Za-z_]|[:/.-]\d))+/g;

export const HYPHEN_GROUPED_ACCOUNT_RE =
  /(?<![\dA-Za-z_])(?<!\d[:/.-])\d{2,6}(?![\dA-Za-z_]|[:/.]\d)(?:-\d{2,6}(?![\dA-Za-z_]|[:/.]\d))+/g;
