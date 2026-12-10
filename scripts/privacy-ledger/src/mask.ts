/**
 * Nothing that names a person, a file or a host leaves the restore tool: every line it prints passes through this,
 * the same rules as scripts/restore-privacy-replay.sh's mask() (ids, e-mail addresses, connection strings, host
 * names, IP addresses, quoted values and an error's DETAIL are masked). The tool prints counts; this is the backstop.
 */
export function mask(text: string): string {
  return text
    .replace(/(postgres(ql)?|https?):\/\/[^\s"]*/g, "<connection>")
    .replace(/(host|hostaddr|user|dbname|password)=\S*/g, "$1=<masked>")
    .replace(/[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}/g, "<id>")
    .replace(/[0-9a-f]{64}/g, "<hmac>")
    .replace(/[^\s@"()]+@[^\s@"()]+/g, "<address>")
    .replace(/"[^"]*"/g, '"<masked>"')
    .replace(/Key \(.*/g, "Key (<masked>)")
    .replace(/(DETAIL|HINT):.*/g, "$1:  <masked>")
    .replace(/Failing row contains.*/g, "Failing row contains (<masked>)")
    .replace(/\b[0-9]{1,3}(\.[0-9]{1,3}){3}\b/g, "<ip>")
    .replace(/\b[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+\.[A-Za-z]{2,}\b/g, "<host>");
}
