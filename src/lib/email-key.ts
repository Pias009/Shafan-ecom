// One key per real inbox, for "once per customer" rules (welcome code, single-use coupons).
// Gmail ignores dots and anything after "+", and googlemail.com is the same mailbox,
// so john.doe+2@googlemail.com and johndoe@gmail.com both become johndoe@gmail.com.
// Other providers keep their dots, but "+tag" sub-addressing is stripped everywhere.
const GMAIL_DOMAINS = new Set(["gmail.com", "googlemail.com"]);

export function emailKey(email: string | null | undefined): string | null {
  const value = (email || "").trim().toLowerCase();
  const at = value.lastIndexOf("@");
  if (at <= 0 || at === value.length - 1) return null;

  let local = value.slice(0, at).split("+")[0];
  let domain = value.slice(at + 1);
  if (GMAIL_DOMAINS.has(domain)) {
    local = local.replace(/\./g, "");
    domain = "gmail.com";
  }
  return local ? `${local}@${domain}` : null;
}
