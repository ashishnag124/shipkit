// Read-only DNS snapshot/compare. lib.mjs validates the domain and nameserver
// (anything that isn't a plain domain name is refused before `dig` runs).
export { validDomain, dnsSnapshot, dnsCompare, readSnapshot } from '../../../resources/scripts/lib.mjs';
