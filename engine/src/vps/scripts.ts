/*
  What runs on a server that is being added (vps.ts): each a script for `sh -s`, over ssh's stdin. Nothing the person typed is in any of them;
  what is put in is made or checked here. Each says what came of it in `LINER key=value` lines (ssh-env.ts saidOf), and doing one twice does
  what doing it once does, as the line may drop at any point and the run goes on from there.

  Those that change the system are given to root's shell. Their work is in a function that gets no stdin: a program that reads it would eat the
  rest of the script.
*/
import { shq } from "../ssh-env.ts";

/** Where Liner Code keeps what only root may change there: which accounts it made, and the way back of a change that is under way. */
const MARKS = "/var/lib/liner-code";
const ROOT = ["set -u", "export LC_ALL=C DEBIAN_FRONTEND=noninteractive UCF_FORCE_CONFFOLD=1", 'PATH="$PATH:/usr/local/sbin:/usr/sbin:/sbin"; export PATH', "umask 022", "cd /", `M=${MARKS}`];
const rooted = (body: string[]) => [...ROOT, "work() {", '[ "$(id -u)" = 0 ] || { echo "LINER fail=root"; return 3; }', 'mkdir -p "$M" && chmod 700 "$M" || { echo "LINER fail=marks"; return 3; }', ...body, "}", "work < /dev/null", ""].join("\n");

const blobOf = (key: string) => {
  const m = /^ssh-ed25519 ([A-Za-z0-9+/=]{60,80})$/.exec(key);
  if (!m) throw new Error("That key can't be given to a server.");
  return m[1];
};

/** Our key in the account's authorized_keys, once, whatever the file was like. */
const addKey = (key: string) => [
  "umask 077",
  'S="$HOME/.ssh"; F="$S/authorized_keys"',
  'mkdir -p "$S" && chmod 700 "$S" && touch "$F" && chmod 600 "$F" || { echo "LINER fail=write"; exit 3; }',
  // A line that names it behind options (a cloud's "log in as ubuntu") lets nobody work, so only one that starts with it counts.
  `if ! grep -q ${shq(`^ssh-ed25519 ${blobOf(key)}`)} "$F"; then`,
  `  if [ -s "$F" ] && [ "$(tail -c 1 "$F" | wc -l | tr -d ' ')" = 0 ]; then echo >> "$F" || { echo "LINER fail=write"; exit 3; }; fi`,
  `  printf '%s\\n' ${shq(`${key} liner-code`)} >> "$F" || { echo "LINER fail=write"; exit 3; }`,
  "fi",
  'if command -v restorecon >/dev/null 2>&1; then restorecon -R "$S" >/dev/null 2>&1; fi',
];

/** The one script that runs on the password: it says that it is in, then puts the key there. */
export const signInScript = (key: string) => ["set -u", 'echo "LINER in=1"', ...addKey(key), 'case "$(ls -ld "$HOME/" | cut -c 1-10)" in ?????w????|????????w?) echo "LINER loose=1";; esac', 'echo "LINER key=1"', ""].join("\n");

/** The same as one line for the provider's web console. */
export const consoleLine = (key: string) => `mkdir -p ~/.ssh && printf '\\n%s\\n' 'ssh-ed25519 ${blobOf(key)} liner-code' >> ~/.ssh/authorized_keys && chmod 700 ~/.ssh && chmod 600 ~/.ssh/authorized_keys`;

/** What the server is and what the account may do there: run on the key, so its answer also proves the key. */
export const PROBE = [
  'PATH="$PATH:/usr/sbin:/sbin"',
  'echo "LINER uid=$(id -u)"',
  'echo "LINER user=$(id -un)"',
  'echo "LINER os=$(uname -s)"',
  "if [ -r /etc/os-release ]; then",
  `  echo "LINER name=$(sed -n 's/^NAME=//p' /etc/os-release | head -n 1 | tr -d '\\"')"`,
  `  echo "LINER release=$(sed -n 's/^VERSION_ID=//p' /etc/os-release | head -n 1 | tr -d '\\"')"`,
  "fi",
  'echo "LINER cores=$(getconf _NPROCESSORS_ONLN 2>/dev/null)"',
  `if [ -r /proc/meminfo ]; then echo "LINER mem=$(awk '/^MemTotal:/ { printf "%.0f", $2 * 1024 }' /proc/meminfo)"; fi`,
  'if command -v useradd >/dev/null 2>&1; then echo "LINER useradd=1"; fi',
  'if command -v sudo >/dev/null 2>&1; then echo "LINER sudo=$(sudo -n true >/dev/null 2>&1 && echo free || echo asks)"; fi',
  'n=""; for c in git curl tar; do command -v $c >/dev/null 2>&1 || n="$n $c"; done; echo "LINER missing=$n"',
  'for c in apt-get dnf yum zypper apk; do if command -v $c >/dev/null 2>&1; then echo "LINER packages=$c"; break; fi; done',
  'echo "LINER done=1"',
  "",
].join("\n");

/** What the person pastes in their provider's console to have a server's tools put in, by its package program. */
export const toolsLine = (packages: string | undefined) => {
  const what = "git curl ca-certificates tar";
  if (packages === "apt-get") return `sudo apt-get update && sudo apt-get install -y ${what}`;
  if (packages === "dnf" || packages === "yum") return `sudo ${packages} install -y ${what}`;
  if (packages === "zypper") return `sudo zypper install -y ${what}`;
  if (packages === "apk") return `apk add ${what}`;
  return undefined;
};

/** The updates that wait, counted without taking any lock. */
const COUNT = `apt-get -s -o Debug::NoLocking=true upgrade 2>/dev/null | grep -c '^Inst '`;

const UNDO = "liner-undo-keys-only";
/** How sshd is set there, for every script that looks at it or changes it. */
const SSHD = [
  // A program that hangs (a dead network disk, a stuck systemd) ends after so many seconds, and never holds the lock (LOCK) in its hands.
  'most() { n=$1; shift; if command -v timeout >/dev/null 2>&1; then timeout -s KILL "$n" "$@" 9>&-; else "$@" 9>&-; fi; }',
  "C=$(readlink -f /etc/ssh/sshd_config 2>/dev/null || echo /etc/ssh/sshd_config); D=/etc/ssh/sshd_config.d; N=$D/00-liner-code.conf; X=$(command -v sshd || echo /usr/sbin/sshd)",
  // What sshd goes by, all its files read.
  "stands() { mkdir -p /run/sshd 2>/dev/null; { most 10 \"$X\" -T 2>/dev/null || most 10 \"$X\" -T -C user=root,host=localhost,addr=127.0.0.1,laddr=127.0.0.1,lport=22 2>/dev/null; } | tr 'A-Z' 'a-z'; }",
  "keysonly() { t=$(stands); echo \"$t\" | grep -q '^passwordauthentication no$' && echo \"$t\" | grep -q '^kbdinteractiveauthentication no$\\|^challengeresponseauthentication no$'; }",
];
/**
  Whether a Match block, in sshd's settings or in a file they name, lets some accounts sign in with a password all the same. A file named
  from inside such a block holds for those accounts alone.
*/
const MATCHES = [
  "looks() {",
  "  [ \"$2\" -lt 5 ] || return 0",
  `  awk -v m="$3" '{ sub(/\\r$/, ""); gsub(/[="]/, " "); k = tolower($1) } k == "match" { m = 1 } m == 1 && (k == "passwordauthentication" || k == "kbdinteractiveauthentication" || k == "challengeresponseauthentication") && tolower($2) == "yes" { print "yes" } k == "include" { for (i = 2; i <= NF; i++) print "file", m + 0, $i }' "$1" 2>/dev/null |`,
  "    while read -r w i g; do",
  '      if [ "$w" = yes ]; then echo yes; continue; fi',
  '      case "$g" in /*) ;; *) g="/etc/ssh/$g";; esac',
  '      for f in $g; do if [ -f "$f" ]; then looks "$f" $(($2 + 1)) "$i"; fi; done',
  "    done",
  "}",
  'some() { if [ -n "$(looks "$C" 0 0)" ]; then echo "LINER exceptions=1"; fi; }',
];

/**
  Root's part of getting the server ready: Git and what else is missing, an account that is Liner Code's alone (no password, no rights over the
  system), our key in it, and its programs kept on while nobody is signed in. An account called liner that Liner Code didn't make is
  somebody's, and so is one it made that was given a password, a group or another person's name since: it is left as it is, and the next name
  is taken. Which ones it made is written down where only root writes.
*/
export function readyScript(key: string) {
  return rooted([
    'E="$M/last.log"',
    "export NEEDRESTART_SUSPEND=1",
    'need=""; for c in git curl tar; do command -v $c >/dev/null 2>&1 || need="$need $c"; done',
    'c=""; for f in /etc/ssl/certs/ca-certificates.crt /etc/pki/tls/certs/ca-bundle.crt /etc/ssl/ca-bundle.pem /etc/ssl/cert.pem; do [ -s "$f" ] && c=1; done; [ -n "$c" ] || need="$need ca-certificates"',
    "if command -v apt-get >/dev/null 2>&1; then",
    // A server just made updates itself for its first minutes, and holds the locks for that.
    '  i=0; until apt-get -o DPkg::Lock::Timeout=300 update > "$E" 2>&1; do i=$((i + 1)); if [ "$i" -ge 30 ] || ! grep -qi "could not get lock\\|unable to lock" "$E"; then break; fi; sleep 10; done',
    '  if [ -n "$need" ]; then',
    '    put() { apt-get -y -o DPkg::Lock::Timeout=300 -o Dpkg::Options::=--force-confdef -o Dpkg::Options::=--force-confold install --no-install-recommends $need > "$E" 2>&1; }',
    // One that was cut off halfway leaves packages to be set up first.
    "    put || { dpkg --force-confdef --force-confold --configure -a >/dev/null 2>&1; put; }",
    "  fi",
    `  echo "LINER updates=$(${COUNT})"`,
    'elif [ -n "$need" ]; then',
    '  if command -v dnf >/dev/null 2>&1; then dnf -y install $need > "$E" 2>&1',
    '  elif command -v yum >/dev/null 2>&1; then yum -y install $need > "$E" 2>&1',
    '  elif command -v zypper >/dev/null 2>&1; then zypper --non-interactive install $need > "$E" 2>&1',
    '  elif command -v apk >/dev/null 2>&1; then apk add $need > "$E" 2>&1; fi',
    "fi",
    'for c in git curl tar; do command -v $c >/dev/null 2>&1 || { [ -f "$E" ] && tail -n 2 "$E" >&2; echo "LINER fail=tools"; return 3; }; done',
    'A=""; new=""',
    "for n in liner liner2 liner3 liner4 liner5 liner6 liner7 liner8 liner9; do",
    '  was=$(cat "$M/$n" 2>/dev/null)',
    '  if u=$(id -u "$n" 2>/dev/null); then',
    '    [ "$u" != 0 ] && [ "$(getent passwd "$n" | cut -d: -f5)" = "Liner Code" ] && [ "$(id -G "$n")" = "$(id -g "$n")" ] || continue',
    '    w=$(getent shadow "$n" | cut -d: -f2)',
    `    if [ "$was" = "$u" ] && [ "$w" = '*' ]; then A=$n; break; fi`,
    // "making": the line dropped between the account and its number, so it is made to the end.
    `    if [ "$was" = making ]; then case "$w" in '*'|'!'|'!!'|'!*') A=$n; new=1; break;; esac; fi`,
    "    continue",
    "  fi",
    '  if [ -e "/home/$n" ] || [ -L "/home/$n" ]; then continue; fi',
    '  s=/bin/bash; [ -x "$s" ] || s=/bin/sh',
    '  echo making > "$M/$n"',
    '  if useradd -m -d "/home/$n" -s "$s" -c "Liner Code" "$n" > "$E" 2>&1; then chmod 700 "/home/$n"; A=$n; new=1; break; fi',
    '  rm -f "$M/$n"',
    "done",
    '[ -n "$A" ] || { [ -f "$E" ] && tail -n 2 "$E" >&2; echo "LINER fail=account"; return 3; }',
    'if [ -n "$new" ]; then',
    // `*` is no password that can be typed, and no lock either: some servers turn a locked account's key away. Nor does it run out one day.
    `  usermod -p '*' "$A" >/dev/null 2>&1; if command -v chage >/dev/null 2>&1; then chage -M -1 -I -1 -E -1 "$A" >/dev/null 2>&1; fi`,
    '  id -u "$A" > "$M/$A"',
    "fi",
    // As the account itself: root writing in a folder another may change could be led anywhere.
    `su -s /bin/sh -c 'sh -s' "$A" <<'LINER_KEY' || { echo "LINER fail=accountkey"; return 3; }`,
    "set -u",
    'cd "$HOME" && chmod go-w "$HOME" || exit 3',
    ...addKey(key),
    "LINER_KEY",
    'if command -v loginctl >/dev/null 2>&1; then loginctl enable-linger "$A" >/dev/null 2>&1; fi',
    ...SSHD,
    // One whose way back is still in place isn't off yet.
    'if [ ! -f "$M/undo.id" ] && keysonly; then echo "LINER keysonly=1"; fi',
    'echo "LINER account=$A"',
  ]);
}

const okAccount = (u: string) => {
  if (!/^[A-Za-z_][A-Za-z0-9_.-]{0,31}$/.test(u)) throw new Error("That account can't be named safely.");
  return shq(u);
};
/** An account's programs kept on while it isn't signed in, by root. */
export const lingerScript = (user: string) => rooted([`loginctl enable-linger ${okAccount(user)} >/dev/null 2>&1`, 'echo "LINER done=1"']);

/** Whether both parts are up and come back after a restart, as the account they run as. */
export const STAY = [
  'U="$(id -un)"',
  // With nobody signed in loginctl may know no such person: the file is what it goes by.
  'l=$(loginctl show-user "$U" -p Linger 2>/dev/null | sed -n "s/^Linger=//p"); [ -e "/var/lib/systemd/linger/$U" ] && l=yes; echo "LINER linger=$l"',
  'if command -v systemctl >/dev/null 2>&1 && systemctl --user show-environment >/dev/null 2>&1; then echo "LINER systemd=1"; fi',
  'echo "LINER server=$(systemctl --user is-enabled liner-server 2>/dev/null)"',
  'echo "LINER headless=$(systemctl --user is-enabled liner-headless 2>/dev/null)"',
  'echo "LINER running=$(systemctl --user is-active liner-server 2>/dev/null)"',
  'echo "LINER done=1"',
  "",
].join("\n");

/* ---------------------------------------------------------------- make it safer */

/**
  Password sign-in off, and its way back. What must hold in every order things can go wrong in: it is never off for good unless our key was seen
  to work after it went off, and what is said of it is so.

  A change has a number of its own (`id`). While <M>/undo.id holds it, the change isn't proven, and a unit that is there after a restart too
  runs undo.sh when its time comes, again and again until it worked. undo.sh takes back what that change put in and nothing else, and lets go
  of its timer only once that is seen to be gone and sshd was told. keepScript, sent only after the proof, takes undo.id away: that one step is
  what makes it stay, and <M>/kept says whose it was, so asking twice gets the same answer. An undo.sh with no undo.id only clears up. All of
  them hold one lock, which goes with whoever held it. Each step is on the disk before the next one leans on it. Nothing may keep the way back
  waiting: what they run is bounded (`most`), and an undo.sh past its time ends a script of ours that has held the lock for over a minute.
*/
const okId = (id: string) => {
  if (!/^[0-9a-f]{16}$/.test(id)) throw new Error("That change can't be named safely.");
  return id;
};
const LOCK = (seconds: number) => `exec 9> "$M/lock" && flock -w ${seconds} 9 && mine holder`;
const HOLDS = [
  // Who has the lock, since when, and what tells that number from another program's that has it later: when it began, in which start of the server.
  "began() { awk '{ print $22 }' \"/proc/$1/stat\" 2>/dev/null; }",
  'mine() { echo "$$ $(began $$) $(cut -d. -f1 /proc/uptime) $(cat /proc/sys/kernel/random/boot_id)" > "$M/$1"; return 0; }',
  'ends() { for h in holder holder.in; do if read -r p b u k < "$M/$h" 2>/dev/null && [ -n "$b" ] && [ "$k" = "$(cat /proc/sys/kernel/random/boot_id)" ] && [ "$(began "$p")" = "$b" ] && [ $(($(cut -d. -f1 /proc/uptime) - u)) -gt 60 ]; then kill -KILL "$p" 2>/dev/null; fi; done; }',
  // Only what is ours: the disks these are on.
  'flush() { most 15 sync -f "$M" /etc "$C" 2>/dev/null; f=$?; case $f in 0) return 0;; 124|137) return 1;; esac; most 15 sync; }',
];
/** With socket activation there may be no sshd at rest: the next one that is started reads the new settings by itself. One that is just starting may have read the old ones. */
const AGAIN = [
  "again() {",
  '  for s in ssh sshd; do case "$(most 10 systemctl is-active $s 2>/dev/null)" in active) most 15 systemctl reload $s >/dev/null 2>&1 || most 15 systemctl restart $s >/dev/null 2>&1; return;; activating|reloading|deactivating) return 1;; esac; done',
  '  p=$(cat /run/sshd.pid /var/run/sshd.pid 2>/dev/null | head -n 1); if [ -n "$p" ]; then kill -HUP "$p" 2>/dev/null; fi',
  "  return 0",
  "}",
];
const CRON = `/etc/cron.d/${UNDO}`;
const UNITS = `/etc/systemd/system/${UNDO}`;
const UNDO_SH = [
  "#!/bin/sh",
  "# Written by Liner Code: lets passwords sign in again as before, unless its key was seen to work without them.",
  'export LC_ALL=C PATH="/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin"',
  `umask 022; cd /; M=${MARKS}`,
  ...SSHD,
  ...HOLDS,
  ...AGAIN,
  // From cron it is asked every minute, which is also how it is seen that cron runs it.
  'if [ "$1" = due ]; then : > "$M/undo.seen"; fi',
  "early() { [ \"$1\" = due ] && read -r from to < \"$M/undo.due\" 2>/dev/null && t=$(date +%s) && [ \"$t\" -ge \"$from\" ] && [ \"$t\" -lt \"$to\" ]; }",
  'if [ "$LINER_LOCKED" = 1 ]; then mine holder.in; else',
  '  exec 9> "$M/lock" || exit 1',
  '  w=0; until flock -w 5 9; do w=$((w + 1)); if [ -f "$M/undo.id" ] && ! early "$1"; then ends; fi; [ "$w" -lt 20 ] || exit 1; done',
  "  mine holder",
  "fi",
  // Looked at with the lock held: the time is set anew once the wait for cron is over. A clock that went back counts as its time.
  'if [ -f "$M/undo.id" ] && early "$1"; then exit 0; fi',
  'i=$(cat "$M/undo.id" 2>/dev/null)',
  'if [ -f "$M/undo.id" ]; then',
  '  if [ -n "$i" ] && grep -qxF "# $i" "$N" 2>/dev/null; then rm -f "$N"; fi',
  '  if [ -n "$i" ] && grep -qF "(start $i)" "$C"; then',
  '    strip() { sed "/(start $i)/,/(end $i)/d" "$C"; }',
  // The file as it was stands beside it, so a full disk doesn't matter, unless somebody changed the settings since.
  '    if [ -s "$C.liner-undo" ] && strip | cmp -s - "$C.liner-undo"; then mv -f "$C.liner-undo" "$C"',
  '    else cp -p "$C" "$C.liner-new" && strip > "$C.liner-new" && [ -s "$C.liner-new" ] && mv -f "$C.liner-new" "$C"; rm -f "$C.liner-new"; fi',
  "  fi",
  '  if [ -n "$i" ] && grep -qF "$i" "$C" "$N" 2>/dev/null; then exit 1; fi',
  "  flush",
  '  mkdir -p /run/sshd 2>/dev/null; most 10 "$X" -t >/dev/null 2>&1 || exit 1',
  "  again || exit 1",
  '  rm -f "$M/undo.id" || exit 1',
  "fi",
  `if [ -e ${UNITS}.timer ] || [ -e ${UNITS}.service ]; then most 15 systemctl disable --now ${UNDO}.timer >/dev/null 2>&1; rm -f ${UNITS}.timer ${UNITS}.service; most 15 systemctl daemon-reload >/dev/null 2>&1; most 15 systemctl reset-failed ${UNDO}.timer ${UNDO}.service >/dev/null 2>&1; fi`,
  `rm -f ${CRON} ${UNITS}.timer.new ${UNITS}.service.new "$C.liner-undo" "$C.liner-new" "$N.new" "$M/undo.due" "$M/undo.seen" "$M/undo.sh"; flush`,
  "exit 0",
];
/** Written whole beside its place, then put there: a disk with no room leaves what was there. */
const place = (path: string, lines: string[], end: string) => [`cat > "${path}.new" <<'${end}' && [ "$(tail -n 1 "${path}.new")" = ${shq(lines.at(-1)!)} ] && mv -f "${path}.new" "${path}"`, ...lines, end];

/**
  Password sign-in off, with the way back in place first (above). `already`: only keys signed in before, so nothing was touched. sshd goes by the
  first word it reads on a setting, so ours is in the first file of its folder where the settings begin with that folder and no such file is
  there, and else at the top of the settings themselves. sshd reads it all once more before it is told to. One of another computer's that isn't
  proven yet is taken back first, and that one hears so when it asks.
*/
export function keysOnlyScript(seconds: number, id: string) {
  const n = Math.max(5, Math.floor(seconds));
  const i = okId(id);
  return rooted([
    ...SSHD,
    ...HOLDS,
    ...AGAIN,
    ...MATCHES,
    '[ -f "$C" ] || { echo "LINER fail=noconfig"; return 3; }',
    'command -v flock >/dev/null 2>&1 || { echo "LINER fail=undo"; return 3; }',
    `${LOCK(90)} || { echo "LINER fail=busy"; return 3; }`,
    'back() { LINER_LOCKED=1 sh "$M/undo.sh"; }',
    `if [ -f "$M/cancelled.${i}" ]; then echo "LINER fail=cancelled"; return 3; fi`,
    'if [ -f "$M/undo.sh" ]; then back || { echo "LINER fail=busy"; return 3; }; fi',
    'if keysonly; then some; echo "LINER already=1"; return 0; fi',
    'if [ ! -e "$C.before-liner-code" ]; then cp -p "$C" "$C.before-liner-code" || { rm -f "$C.before-liner-code"; echo "LINER fail=backup"; return 3; }; fi',
    'cp -p "$C" "$C.liner-undo" && cmp -s "$C" "$C.liner-undo" || { rm -f "$C.liner-undo"; echo "LINER fail=backup"; return 3; }',
    // Longer by the wait for cron below, which holds the lock.
    `t=$(date +%s); echo "$t $((t + ${n + 90}))" > "$M/undo.due"`,
    ...place("$M/undo.sh", UNDO_SH, "LINER_UNDO"),
    `[ -f "$M/undo.sh" ] && sh -n "$M/undo.sh" && echo ${i} > "$M/undo.id" && [ "$(cat "$M/undo.id")" = ${i} ] || { rm -f "$M/undo.sh" "$M/undo.sh.new" "$M/undo.id" "$C.liner-undo" "$M/undo.due"; echo "LINER fail=undo"; return 3; }`,
    // The way back, seen to stand before anything changes: a unit that a restart starts again, else a line cron was seen to run.
    "armed=",
    "if [ -d /run/systemd/system ]; then",
    ...place(`${UNITS}.service`, ["[Unit]", "Description=Lets passwords sign in again, unless Liner Code's key was seen to work without them", `RequiresMountsFor=${MARKS}`, "", "[Service]", "Type=oneshot", `ExecStart=/bin/sh ${MARKS}/undo.sh`], "LINER_SERVICE"),
    ...place(`${UNITS}.timer`, ["[Unit]", "Description=The time of Liner Code's way back to passwords", "", "[Timer]", `OnActiveSec=${n}`, "OnUnitInactiveSec=20", "AccuracySec=1s", "", "[Install]", "WantedBy=timers.target"], "LINER_TIMER"),
    `  most 15 systemctl daemon-reload >/dev/null 2>&1; most 15 systemctl enable --now ${UNDO}.timer >/dev/null 2>&1`,
    `  if [ "$(most 10 systemctl is-enabled ${UNDO}.timer 2>/dev/null)" = enabled ] && [ "$(most 10 systemctl is-active ${UNDO}.timer 2>/dev/null)" = active ] && [ -s ${UNITS}.service ]; then armed=1; fi`,
    "elif [ -d /etc/cron.d ]; then",
    `  rm -f "$M/undo.seen"; echo ${shq(`* * * * * root /bin/sh ${MARKS}/undo.sh due`)} > ${CRON} && chmod 644 ${CRON}`,
    '  w=0; while [ ! -f "$M/undo.seen" ] && [ "$w" -lt 75 ]; do sleep 1; w=$((w + 1)); done; if [ -f "$M/undo.seen" ]; then armed=1; fi',
    '  t=$(date +%s); echo "$t $((t + ' + n + '))" > "$M/undo.due"',
    "fi",
    // A way back that isn't surely on the disk wouldn't be there after a restart.
    '[ -n "$armed" ] && flush || { back; echo "LINER fail=undo"; return 3; }',
    // Only where root's password works now: a stricter word of the person's stays.
    "set -- 'PasswordAuthentication no' 'KbdInteractiveAuthentication no'",
    "if stands | grep -q '^permitrootlogin yes$'; then set -- \"$@\" 'PermitRootLogin prohibit-password'; fi",
    "first=$(awk '{ sub(/\\r$/, \"\") } /^[ \\t]*(#|$)/ { next } { print tolower($1), $2; exit }' \"$C\")",
    'if [ -d "$D" ] && [ ! -e "$N" ] && [ "$first" = "include $D/*.conf" ]; then',
    `  { echo '# Written by Liner Code: only keys sign in. Remove this file and reload ssh to undo it.'; echo '# ${i}'; printf '%s\\n' "$@"; } > "$N.new" && chmod 600 "$N.new" && mv -f "$N.new" "$N"; rm -f "$N.new"`,
    `  if ! keysonly && grep -qxF '# ${i}' "$N" 2>/dev/null; then rm -f "$N"; fi`,
    "fi",
    "if ! keysonly; then",
    `  cp -p "$C" "$C.liner-new" && { echo '# Liner Code: only keys sign in (start ${i}). Take these lines out to undo it.'; printf '%s\\n' "$@"; echo '# Liner Code: only keys sign in (end ${i}).'; cat "$C.liner-undo"; } > "$C.liner-new" && mv -f "$C.liner-new" "$C"; rm -f "$C.liner-new"`,
    "fi",
    "if command -v restorecon >/dev/null 2>&1; then restorecon \"$C\" \"$N\" >/dev/null 2>&1; fi",
    "flush",
    `if ! most 10 "$X" -t > "$M/last.log" 2>&1 || ! keysonly; then tail -n 1 "$M/last.log" >&2; back; echo "LINER fail=refused"; return 3; fi`,
    'again || { back; echo "LINER fail=refused"; return 3; }',
    'echo "LINER off=1"',
  ]);
}

/** Said by both of the next two: the change was kept, as its answer was lost. */
const KEPT = (i: string) => `[ ! -f "$M/undo.id" ] && [ "$(cat "$M/kept" 2>/dev/null)" = ${i} ] && keysonly`;

/** Everything as it was before this change, now rather than when its time comes, or word that it was kept after all. A change still on its way there is called off. */
export const undoScript = (id: string) => {
  const i = okId(id);
  return rooted([
    ...SSHD,
    ...HOLDS,
    ...MATCHES,
    `${LOCK(90)} || { echo "LINER fail=busy"; return 3; }`,
    `if ${KEPT(i)}; then some; echo "LINER kept=yes"; return 0; fi`,
    // One for each change: another computer's word takes none of ours away.
    `: > "$M/cancelled.${i}"; find "$M" -name 'cancelled.*' -mtime +0 -exec rm -f {} + 2>/dev/null`,
    `if [ "$(cat "$M/undo.id" 2>/dev/null)" = ${i} ]; then LINER_LOCKED=1 sh "$M/undo.sh"; fi`,
    // Another computer's change stands there now: ours is gone, and theirs isn't ours to speak of.
    'if keysonly; then echo "LINER passwords=off"; else echo "LINER passwords=on"; fi',
    `if [ "$(cat "$M/undo.id" 2>/dev/null)" = ${i} ] || grep -qF ${i} "$C" "$N" 2>/dev/null; then echo "LINER undone=no"; elif [ -f "$M/undo.id" ]; then echo "LINER undone=other"; else echo "LINER undone=yes"; fi`,
  ]);
};

/** The change kept, once the key was seen to work after it. */
export const keepScript = (id: string) => {
  const i = okId(id);
  return rooted([
    ...SSHD,
    ...HOLDS,
    ...MATCHES,
    `${LOCK(60)} || { echo "LINER fail=busy"; return 3; }`,
    `if ! { ${KEPT(i)}; }; then`,
    `  if [ "$(cat "$M/undo.id" 2>/dev/null)" != ${i} ] || ! keysonly; then echo "LINER kept=no"; return 0; fi`,
    `  echo ${i} > "$M/kept.new" && [ "$(cat "$M/kept.new")" = ${i} ] && mv -f "$M/kept.new" "$M/kept" && flush && rm -f "$M/undo.id" && flush || { echo "LINER fail=write"; return 3; }`,
    "fi",
    'if [ -f "$M/undo.sh" ]; then LINER_LOCKED=1 sh "$M/undo.sh"; fi',
    "some",
    'echo "LINER kept=yes"',
  ]);
};

const UPDATES = "liner-updates";
/** The updates that wait, put in by a program of its own there, which a dropped line doesn't stop. One that runs already is left to go on. Nothing is removed for them, and no settings the person changed are replaced. */
export const updatesScript = () =>
  rooted([
    'S="$M/updates"',
    'if [ -f "$S.pid" ] && [ ! -f "$S.code" ] && kill -0 "$(cat "$S.pid")" 2>/dev/null; then echo "LINER started=1"; return 0; fi',
    'rm -f "$S.code" "$S.log" "$S.pid"',
    "cat > \"$S.sh\" <<'LINER_UPDATES'",
    "#!/bin/sh",
    `S=${MARKS}/updates; echo $$ > "$S.pid"`,
    'export LC_ALL=C DEBIAN_FRONTEND=noninteractive UCF_FORCE_CONFFOLD=1 NEEDRESTART_MODE=a PATH="/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin"',
    "cd /",
    'apt-get -o DPkg::Lock::Timeout=600 update >/dev/null 2>&1 < /dev/null',
    'up() { apt-get -y -o DPkg::Lock::Timeout=600 -o Dpkg::Options::=--force-confdef -o Dpkg::Options::=--force-confold upgrade >> "$S.log" 2>&1 < /dev/null; }',
    "up || { dpkg --force-confdef --force-confold --configure -a >> \"$S.log\" 2>&1 < /dev/null; up; }",
    'c=$?; echo "$c" > "$S.part" && mv "$S.part" "$S.code"',
    "LINER_UPDATES",
    'chmod 700 "$S.sh"',
    `systemctl reset-failed ${UPDATES}.service >/dev/null 2>&1`,
    `if ! { command -v systemd-run >/dev/null 2>&1 && systemd-run --quiet --unit=${UPDATES} /bin/sh "$S.sh" >/dev/null 2>&1; }; then if command -v setsid >/dev/null 2>&1; then setsid sh "$S.sh" >/dev/null 2>&1 & else nohup sh "$S.sh" >/dev/null 2>&1 & fi; fi`,
    "i=0; while [ ! -f \"$S.pid\" ] && [ \"$i\" -lt 10 ]; do i=$((i + 1)); sleep 1; done",
    '[ -f "$S.pid" ] || { echo "LINER fail=start"; return 3; }',
    'echo "LINER started=1"',
  ]);
/** How that stands: `code` once it ended, how many went in, and whether the server wants a restart. */
export const updatesNow = () =>
  rooted([
    'S="$M/updates"',
    'if [ -f "$S.code" ]; then echo "LINER code=$(cat "$S.code")"; elif [ -f "$S.pid" ] && kill -0 "$(cat "$S.pid")" 2>/dev/null; then echo "LINER going=1"; else sleep 1; if [ -f "$S.code" ]; then echo "LINER code=$(cat "$S.code")"; else echo "LINER code=lost"; fi; fi',
    // Twice where the first was cut off and gone on with: all of them went in.
    `echo "LINER count=$(sed -n 's/^\\([0-9][0-9]*\\) upgraded,.*/\\1/p' "$S.log" 2>/dev/null | awk '{ n += $1 } END { print n + 0 }')"`,
    'if [ -f /var/run/reboot-required ] || [ -f /run/reboot-required ]; then echo "LINER restart=1"; fi',
    'if [ -f "$S.code" ] && [ "$(cat "$S.code")" != 0 ]; then grep "^E:" "$S.log" | tail -n 1 >&2; fi',
    'echo "LINER done=1"',
  ]);

/** Which start of the server this is: another after a restart. A machine's own number, and when its first process began. */
const BOOT = "$(cat /proc/sys/kernel/random/boot_id 2>/dev/null)-$(awk '{ print $22 }' /proc/1/stat 2>/dev/null)";
export const BOOTED = [`echo "LINER boot=${BOOT}"`, "echo \"LINER server=$(systemctl --user is-active liner-server 2>/dev/null)\"", "echo \"LINER headless=$(systemctl --user is-active liner-headless 2>/dev/null)\"", 'echo "LINER done=1"', ""].join("\n");
/** A restart in two seconds, so this answers first. */
export const restartScript = () => rooted(["if command -v systemd-run >/dev/null 2>&1; then systemd-run --quiet --on-active=2 systemctl reboot >/dev/null 2>&1; else (sleep 2; reboot) >/dev/null 2>&1 & fi", 'echo "LINER done=1"']);
