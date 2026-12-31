const isLocal = (code: number) => (code >= 65 && code <= 90) || (code >= 97 && code <= 122) || (code >= 48 && code <= 57) || code === 46 || code === 95 || code === 37 || code === 43 || code === 45;
const isDomain = (code: number) => (code >= 65 && code <= 90) || (code >= 97 && code <= 122) || (code >= 48 && code <= 57) || code === 46 || code === 45;
const isLetter = (code: number) => (code >= 65 && code <= 90) || (code >= 97 && code <= 122);

/**
 * Extracts email addresses from a header in linear time using single-pass character scans.
 */
export function extractEmails(header?: string): string[] {
  if (!header) return [];
  const found: string[] = [];
  const length = header.length;
  let from = 0;
  let at = header.indexOf('@', from + 1);
  while (at !== -1) {
    let start = at;
    while (start > from && isLocal(header.charCodeAt(start - 1))) start--;
    let domainEnd = at + 1;
    while (domainEnd < length && isDomain(header.charCodeAt(domainEnd))) domainEnd++;
    // The domain part ends at the last dot of the run that is followed by two or more letters, with a domain character before that dot.
    let end = -1;
    for (let dot = domainEnd - 1; dot >= at + 2; dot--) {
      if (header.charCodeAt(dot) !== 46) continue;
      let letters = dot + 1;
      while (letters < domainEnd && isLetter(header.charCodeAt(letters))) letters++;
      if (letters - dot - 1 >= 2) {
        end = letters;
        break;
      }
    }
    if (start < at && end !== -1) {
      found.push(header.slice(start, end).trim());
      from = end;
      at = header.indexOf('@', from + 1);
    } else {
      at = header.indexOf('@', Math.max(at + 1, from + 1));
    }
  }
  return found;
}

const LINE_TERMINATORS = /[\n\r\u2028\u2029]/;

/**
 * Splits `name <address>` on the first line in linear time, taking the last `<` before a later `>`.
 */
function splitNameAddress(header: string): { name: string; address: string } | undefined {
  const terminator = header.search(LINE_TERMINATORS);
  const lineEnd = terminator === -1 ? header.length : terminator;
  const lastGt = header.lastIndexOf('>');
  for (let q = Math.min(lineEnd, header.length) - 1; q >= 0; q--) {
    if (header.charCodeAt(q) !== 60) continue;
    if (q + 1 >= header.length || header.charCodeAt(q + 1) === 62 || lastGt <= q + 1) continue;
    return { name: header.slice(0, q), address: header.slice(q + 1, header.indexOf('>', q + 1)) };
  }
  return undefined;
}

export function extractFrom(header?: string): { address?: string; name?: string } | undefined {
  if (!header) return undefined;
  const m = splitNameAddress(header);
  if (m) {
    const rawName = m.name;
    const name = rawName ? rawName.replace(/"/g, '').trim() : undefined;
    const addr = m.address ? m.address.trim() : undefined;
    const result: { address?: string; name?: string } = {};
    if (addr) result.address = addr;
    if (name) result.name = name;
    return result;
  }
  const emails = extractEmails(header);
  if (emails[0]) return { address: emails[0] };
  return { address: header.trim() };
}
