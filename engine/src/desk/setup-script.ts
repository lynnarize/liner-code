/*
  What root does once on a server so its bots can have computers there (setup.ts sends it): a small desktop and Chrome, an account for each
  bot that is nobody's else, the program that runs one (helper.ts), the one right to start it, and the fence round those accounts. Run twice
  it does what running it once does, and it takes nothing away that it didn't put there. Each line it says is `LINER key=value` (ssh-env.ts saidOf).
*/
import { shq } from "../ssh-env.ts";
import { DESK_HELPER } from "./helper.ts";

/** How many bots of one server can have a computer. Raising it needs the helper's own rule for a name raised too. */
export const DESKS_MOST = 9;
export const DESK_PROGRAM = "/usr/local/lib/liner-code/desk";
/** What the program and the fence are, together: an update that changes either asks to be set up again. */
export const DESK_VERSION = 1;
const PACKAGES = "sudo nftables python3-minimal tigervnc-standalone-server openbox tint2 xterm xauth x11-utils dbus dbus-x11 hsetroot pcmanfm fonts-noto-core fonts-noto-cjk fonts-noto-color-emoji";

/**
  Where no desktop may go, for its own programs and for any page it opens: this computer itself, the networks behind it and the address where a
  cloud keeps a server's own keys. Names are still looked up (53), wherever the server's own resolver is.
*/
const FENCE = (uids: string) => `table inet liner_desk
delete table inet liner_desk
table inet liner_desk {
  chain out {
    type filter hook output priority 0; policy accept;
    meta skuid != { ${uids} } accept
    meta l4proto { tcp, udp } th dport 53 accept
    ip daddr { 0.0.0.0/8, 10.0.0.0/8, 100.64.0.0/10, 127.0.0.0/8, 169.254.0.0/16, 172.16.0.0/12, 192.168.0.0/16 } meta l4proto tcp reject with tcp reset
    ip daddr { 0.0.0.0/8, 10.0.0.0/8, 100.64.0.0/10, 127.0.0.0/8, 169.254.0.0/16, 172.16.0.0/12, 192.168.0.0/16, 224.0.0.0/3 } reject
    ip6 daddr { ::1, ::ffff:0:0/96, fc00::/7, fe80::/10, ff00::/8 } reject
    fib daddr type local reject
    tcp dport { 25, 465, 587 } reject
  }
}
`;

/** `account`: who Liner Code runs as there, who alone may start a desktop. */
export function deskScript(account: string, o: { chrome?: "skip" } = {}) {
  if (!/^[A-Za-z_][A-Za-z0-9_.-]{0,31}$/.test(account)) throw new Error("That isn't an account Liner Code can give a computer to.");
  const names = Array.from({ length: DESKS_MOST }, (_, i) => `liner-desk${i + 1}`);
  return [
    "set -u",
    "export LC_ALL=C DEBIAN_FRONTEND=noninteractive NEEDRESTART_SUSPEND=1",
    'PATH="$PATH:/usr/local/sbin:/usr/sbin:/sbin"; export PATH',
    "umask 022; cd /",
    "work() {",
    '[ "$(id -u)" = 0 ] || { echo "LINER fail=root"; return 3; }',
    `id -u ${shq(account)} >/dev/null 2>&1 || { echo "LINER fail=account"; return 3; }`,
    'command -v apt-get >/dev/null 2>&1 || { echo "LINER fail=system"; return 3; }',
    '[ "$(df -Pk /usr | awk \'NR == 2 { print $4 }\')" -ge 2000000 ] || { echo "LINER fail=disk"; return 3; }',
    "E=$(mktemp)",
    'echo "LINER step=packages"',
    'apt-get -o DPkg::Lock::Timeout=300 update > "$E" 2>&1',
    `put() { apt-get -y -o DPkg::Lock::Timeout=300 -o Dpkg::Options::=--force-confdef -o Dpkg::Options::=--force-confold install --no-install-recommends "$@" > "$E" 2>&1; }`,
    `put ${PACKAGES} || { dpkg --force-confdef --force-confold --configure -a >/dev/null 2>&1; put ${PACKAGES}; } || { tail -n 2 "$E" >&2; rm -f "$E"; echo "LINER fail=packages"; return 3; }`,
    ...(o.chrome === "skip"
      ? []
      : [
          'echo "LINER step=chrome"',
          "if ! command -v google-chrome-stable >/dev/null 2>&1 && ! command -v chromium >/dev/null 2>&1; then",
          "  a=$(dpkg --print-architecture); D=$(mktemp -d); chmod 755 \"$D\"",
          // Chrome's own package, which brings its own updates along. Where Google has none for this machine, Debian's Chromium is one too; Ubuntu's is a snap, which can't be driven.
          '  { command -v curl >/dev/null 2>&1 || put curl ca-certificates; curl -fsSL --retry 3 -o "$D/chrome.deb" "https://dl.google.com/linux/direct/google-chrome-stable_current_$a.deb" 2> "$E" && put "$D/chrome.deb"; } || { ! grep -qi "^ID=ubuntu" /etc/os-release && put chromium; }',
          '  rm -rf "$D"',
          "fi",
          'command -v google-chrome-stable >/dev/null 2>&1 || command -v chromium >/dev/null 2>&1 || { tail -n 2 "$E" >&2; rm -f "$E"; echo "LINER fail=chrome"; return 3; }',
        ]),
    'rm -f "$E"',
    'echo "LINER step=accounts"',
    'uids=""',
    `for n in ${names.join(" ")}; do`,
    // An account of that name that isn't ours is somebody's, and none of it is touched.
    '  if id -u "$n" >/dev/null 2>&1; then [ "$(getent passwd "$n" | cut -d: -f5)" = "Liner Code computer" ] || { echo "LINER fail=taken"; return 3; }',
    '  else useradd --create-home --shell /bin/bash --comment "Liner Code computer" "$n" >/dev/null 2>&1 || { echo "LINER fail=accounts"; return 3; }; fi',
    '  chmod 700 "/home/$n"; uids="$uids${uids:+, }$(id -u "$n")"',
    "done",
    "mkdir -p /usr/local/lib/liner-code /etc/liner-code; chmod 755 /usr/local/lib/liner-code /etc/liner-code",
    `cat > ${DESK_PROGRAM}.new <<'LINER_DESK_END'`,
    DESK_HELPER.trimEnd(),
    "LINER_DESK_END",
    `chown root:root ${DESK_PROGRAM}.new; chmod 755 ${DESK_PROGRAM}.new; mv -f ${DESK_PROGRAM}.new ${DESK_PROGRAM}`,
    'echo "LINER step=fence"',
    "cat > /etc/liner-code/desk.nft <<LINER_FENCE_END",
    FENCE("$uids").trimEnd(),
    "LINER_FENCE_END",
    'nft -f /etc/liner-code/desk.nft || { echo "LINER fail=fence"; return 3; }',
    "if [ -d /run/systemd/system ]; then",
    "  cat > /etc/systemd/system/liner-desk-fence.service <<'LINER_UNIT_END'",
    "[Unit]\nDescription=Keeps the computers of Liner Code's bots away from this server's own network\nAfter=nftables.service ufw.service\nPartOf=nftables.service\n\n[Service]\nType=oneshot\nRemainAfterExit=yes\nExecStart=/usr/sbin/nft -f /etc/liner-code/desk.nft\n\n[Install]\nWantedBy=multi-user.target nftables.service",
    "LINER_UNIT_END",
    "  systemctl daemon-reload >/dev/null 2>&1; systemctl enable --now liner-desk-fence.service >/dev/null 2>&1",
    "fi",
    // The right comes last: until all else stands, nothing can start one.
    "S=$(mktemp /etc/sudoers.d/.liner-desk.XXXXXX)",
    `printf '%s\\n' ${shq(`${account} ALL=(${names.join(",")}) NOPASSWD: ${DESK_PROGRAM}`)} > "$S"; chmod 440 "$S"`,
    'visudo -cf "$S" >/dev/null 2>&1 || { rm -f "$S"; echo "LINER fail=right"; return 3; }',
    'mv -f "$S" /etc/sudoers.d/liner-desk',
    `echo ${DESK_VERSION} > /etc/liner-code/desk-version; chmod 644 /etc/liner-code/desk-version`,
    'echo "LINER desk=1"',
    "}",
    "work < /dev/null",
    "",
  ].join("\n");
}
