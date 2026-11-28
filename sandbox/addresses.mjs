/**
 * Phase 45 (TFP-229): which addresses the sandbox's proxy may connect to for a remote host. Only a public unicast
 * address: anything loopback, private, link-local, shared, reserved, documentation, multicast or unspecified is
 * refused, so a DNS answer can't point the proxy at the host, at Docker's networks or at the LAN. An IPv6 address that
 * carries an IPv4 one (IPv4-mapped, IPv4-compatible, NAT64's well-known prefix, 6to4) is judged by the IPv4 address it
 * carries; Teredo and NAT64's local-use prefix are refused outright.
 *
 * Local targets never come here: they go through Mr Onion's relay on the host (src/lib/sandbox/relay.ts).
 *
 * Plain JavaScript with no imports beyond Node's, because it runs in the sandbox image as it is
 * (sandbox/Dockerfile copies it beside proxy.mjs), and the unit tests import this same file.
 */
import { isIPv4, isIPv6 } from "node:net";

/** [first address as a number, prefix length, what it is] for IPv4. */
const V4_REFUSED = [
    ["0.0.0.0", 8, "this network"],
    ["10.0.0.0", 8, "private"],
    ["100.64.0.0", 10, "shared (carrier-grade NAT)"],
    ["127.0.0.0", 8, "loopback"],
    ["169.254.0.0", 16, "link-local"],
    ["172.16.0.0", 12, "private"],
    ["192.0.0.0", 24, "IETF protocol assignments"],
    ["192.0.2.0", 24, "documentation"],
    ["192.88.99.0", 24, "6to4 relay anycast"],
    ["192.168.0.0", 16, "private"],
    ["198.18.0.0", 15, "benchmarking"],
    ["198.51.100.0", 24, "documentation"],
    ["203.0.113.0", 24, "documentation"],
    ["224.0.0.0", 4, "multicast"],
    ["240.0.0.0", 4, "reserved"],
].map(([address, bits, what]) => [v4Number(address), bits, what]);

function v4Number(address) {
    return address.split(".").reduce((value, part) => value * 256 + Number(part), 0);
}

function v4Refusal(address) {
    const value = v4Number(address);
    for (const [first, bits, what] of V4_REFUSED) {
        const size = 2 ** (32 - bits);
        if (value >= first && value < first + size) return what;
    }
    return null;
}

/** The eight 16-bit groups of an IPv6 address (a zone, `%eth0`, dropped), or null if it isn't one. */
export function ipv6Groups(address) {
    const plain = address.replace(/^\[|\]$/g, "").replace(/%.*$/, "");
    if (!isIPv6(plain)) return null;
    let text = plain.toLowerCase();
    // A trailing dotted IPv4 part (::ffff:127.0.0.1) becomes two groups.
    const dotted = /(\d+\.\d+\.\d+\.\d+)$/.exec(text);
    if (dotted) {
        const value = v4Number(dotted[1]);
        text = `${text.slice(0, -dotted[1].length)}${(Math.floor(value / 65536)).toString(16)}:${(value % 65536).toString(16)}`;
    }
    const [head, tail] = text.includes("::") ? text.split("::") : [text, null];
    const headGroups = head ? head.split(":") : [];
    const tailGroups = tail ? tail.split(":") : [];
    const missing = 8 - headGroups.length - tailGroups.length;
    const groups = [...headGroups, ...(tail === null ? [] : Array(missing).fill("0")), ...tailGroups].map((group) => parseInt(group, 16));
    return groups.length === 8 && groups.every((group) => Number.isInteger(group) && group >= 0 && group <= 0xffff) ? groups : null;
}

function v4From(high, low) {
    return [high >> 8, high & 0xff, low >> 8, low & 0xff].join(".");
}

function v6Refusal(groups) {
    const [a, b, c, d, e, f, g, h] = groups;
    const zeroTo = (n) => groups.slice(0, n).every((group) => group === 0);
    if (zeroTo(8)) return "unspecified";
    if (zeroTo(7) && h === 1) return "loopback";
    // IPv4-mapped (::ffff:a.b.c.d) and the old IPv4-compatible form (::a.b.c.d): the IPv4 address decides.
    if (zeroTo(5) && f === 0xffff) return carried(v4From(g, h), "IPv4-mapped");
    if (zeroTo(6)) return carried(v4From(g, h), "IPv4-compatible");
    // NAT64's well-known prefix carries an IPv4 address too; its local-use prefix is someone's own network.
    if (a === 0x64 && b === 0xff9b && c === 0 && d === 0 && e === 0 && f === 0) return carried(v4From(g, h), "NAT64");
    if (a === 0x64 && b === 0xff9b && c === 1) return "NAT64 local-use";
    // 6to4 (2002:a.b.c.d::/16) carries an IPv4 address in its second and third groups.
    if (a === 0x2002) return carried(v4From(b, c), "6to4");
    if (a === 0x2001 && b === 0) return "Teredo";
    if (a === 0x2001 && b === 0xdb8) return "documentation";
    if (a === 0x2001 && b < 0x200) return "IETF protocol assignments";
    if (a === 0x100 && b === 0 && c === 0 && d === 0) return "discard-only";
    if ((a & 0xfe00) === 0xfc00) return "unique local (private)";
    if ((a & 0xffc0) === 0xfe80) return "link-local";
    if ((a & 0xffc0) === 0xfec0) return "site-local";
    if ((a & 0xff00) === 0xff00) return "multicast";
    // Global unicast is 2000::/3; anything outside it isn't a public address.
    if ((a & 0xe000) !== 0x2000) return "reserved";
    return null;
}

function carried(v4, form) {
    const refusal = v4Refusal(v4);
    return refusal ? `${form} ${refusal} (${v4})` : null;
}

/**
 * Why the proxy won't connect to this address for a remote host ("private", "loopback", "IPv4-mapped loopback
 * (127.0.0.1)" and so on), or null for a public unicast address. Anything that isn't an IP address is refused too.
 */
export function addressRefusal(address) {
    const plain = String(address).replace(/^\[|\]$/g, "");
    if (isIPv4(plain)) return v4Refusal(plain);
    const groups = ipv6Groups(plain);
    if (groups) return v6Refusal(groups);
    return "not an IP address";
}
