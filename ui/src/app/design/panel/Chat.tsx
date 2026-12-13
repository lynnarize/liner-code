/*
  The panel's Chat tab (board Working): the design's session, its real timeline, with the message box at the panel's foot
  while this tab shows (the box leaves the canvas then), and an agent's ask docked above the box as in Code. The parts are
  Chat.tsx's (ChatPanel) and Dock.tsx's: the one composer and the one conversation move here from the canvas, never a copy.
  Kept mounted while another tab shows (Panel.tsx), it holds nothing then, and the box stays on the canvas.
*/
import { ChatPanel } from "../Chat";

export function ChatTab() {
  return <ChatPanel />;
}
