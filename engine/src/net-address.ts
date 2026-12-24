/*
  Which way this computer reaches the internet now, by the address it would send from. An agent tool that sat idle keeps its
  connection to its model open; when a VPN goes on or off or the Wi-Fi changes, that connection is dead, and a message sent on it
  waits for minutes until the tool gives it up. So the runtime looks at the address before it uses an idle session again (cutOff).
  Nothing is sent anywhere to learn it. Where this comes from is in THIRD_PARTY_NOTICES.md.
*/
import { createSocket } from "node:dgram";
import { networkInterfaces } from "node:os";

/**
  The address new connections to the internet go out from; undefined with no way out, and on Windows, whose firewall may ask the
  person about a socket. Connecting a UDP socket only asks the system for its route: no packet leaves. The address asked about is
  one kept for documentation, since a well-known server may have a route of its own past a VPN.
*/
export async function internetAddress(): Promise<string | undefined> {
  if (process.platform === "win32") return undefined;
  const socket = createSocket("udp4");
  try {
    await new Promise<void>((done, fail) => {
      socket.once("error", fail);
      socket.connect(443, "192.0.2.1", (e?: Error) => (e ? fail(e) : done()));
    });
    return socket.address().address;
  } catch {
    return undefined;
  } finally {
    socket.close();
  }
}

/**
  Whether every one of these addresses is on a network card here now: a connection mostly lives on when another card takes over, and
  dies when its own is gone or a tunnel (which has no hardware address) takes over or ends. Yes where the list can't be read.
*/
export function onNetworkCards(...addresses: string[]): boolean {
  try {
    const cards = Object.values(networkInterfaces()).flatMap((x) => x ?? []).filter((x) => x.mac !== "00:00:00:00:00:00");
    return addresses.every((a) => cards.some((x) => x.address === a));
  } catch {
    return true;
  }
}
