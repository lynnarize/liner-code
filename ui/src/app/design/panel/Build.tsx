/*
  The panel's Build tab (board Build): the frames against the project's files in groups (ahead of the code, new file, in
  step, code is ahead, not for code), what will change in the picked file, and at the panel's foot one action, Build N
  frames. The top row's Build pill opens it (panel/tabs.ts openPanelTab). The list, the foot and the asks they send are
  BuildTab.tsx's; this file puts the foot in the panel's foot slot (inspect/slots.ts FOOT) while the tab shows.
*/
import { createElement } from "react";
import { BuildFoot, BuildTab as BuildList } from "../BuildTab";
import { FOOT } from "../inspect/slots";

export function BuildTab() {
  return <BuildList />;
}

{
  const entry = { id: "build", render: (tab: string) => (tab === "build" ? createElement(BuildFoot) : null) };
  const i = FOOT.findIndex((x) => x.id === "build");
  if (i >= 0) FOOT[i] = entry;
  else FOOT.push(entry);
}
