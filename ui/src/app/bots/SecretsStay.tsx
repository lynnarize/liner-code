/*
  Said where a bot is moved to a server: the secrets and logins it may use here (Settings › Vault) stay on this computer, so its work there
  goes without them. Nothing when it uses none.
*/
import { useVault } from "../settings/Vault";
import { staysLine } from "../settings/vault-words";
import * as os from "../os";

export function SecretsStay({ bots, server }: { bots: readonly { id: string; name: string }[]; server: string }) {
  const { view } = useVault();
  const line = staysLine(view?.entries ?? [], bots, server, os.here, view?.logins);
  return line ? <p className="lc-mv-l">{line}</p> : null;
}
