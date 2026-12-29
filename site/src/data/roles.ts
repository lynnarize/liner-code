// The roles New bot offers, straight from the app (contracts/src/bot-roles.ts), in the few words the home page has room for. Their faces
// are pictures drawn by the app; a role without one is left out until its picture is in assets/home/faces.
import { BOT_ROLES } from '../../../contracts/src/bot-roles.ts';

const faces = import.meta.glob<{ default: ImageMetadata }>('../assets/home/faces/*.webp', { eager: true });
export const face = (name: string) => faces[`../assets/home/faces/${name}.webp`]?.default;

// The first two sentences of a job that say what it does. What a bot asks first, and what it watches for in others' code, can wait.
const LATER = /^(Ask me which|Look for what would)/;
const short = (job: string) => job.split(/(?<=\.) /).filter((s) => !LATER.test(s)).slice(0, 2).join(' ');
// Its second sentence is about how customers are kept apart from this chat, more than there is room for.
const SAID: Record<string, string> = { 'telegram-support': 'Help me answer the customers who write to me on Telegram.' };

export const roles = BOT_ROLES.flatMap((r) => {
  const picture = face(`${r.face.shape}-${r.face.tint}`);
  if (!picture) {
    console.warn(`Liner Code site: the role ${r.name} has no picture ${r.face.shape}-${r.face.tint}.webp, so the home page leaves it out.`);
    return [];
  }
  return [{
    face: picture,
    says: {
      name: r.name,
      line: `${r.line}.`,
      job: `“${SAID[r.id] ?? short(r.job)}”`,
      skill: r.skill.name,
      wakes: `${r.routine.chip}: ${r.routine.title}`,
      limit: r.limit === 'reads' ? 'Only reads' : 'Shows you before it lands',
    },
  }];
});
