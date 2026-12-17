// node stage.mjs   fills the Demo build's sidebar with a few finished sessions, once
import { rpc } from './rpc.mjs';
const W = (ms) => new Promise((r) => setTimeout(r, ms));
const st = (await rpc('state.get')).result, sample = st.projects.find((p) => p.name === 'Sample project');
const asks = [["Wrap round to tomorrow's first tide", 'auto'], ['Rename tideHeight to heightAt', 'auto'], ['Show the next high tide first', 'auto'], ["Mark tomorrow's first high tide in the label", 'ask'], ['Handle stations with only one tide a day', 'auto']];
for (const [text, access] of asks) {
  if (st.threads.find((t) => t.title.startsWith(text.slice(0, 18)))) continue;
  const o = await rpc('thread.create', { projectId: sample.id, agent: '@demo:demo', access });
  await rpc('thread.send', { id: o.result.id, text });
  await W(9000);
}
const after = (await rpc('state.get')).result;
console.log(after.threads.map((t) => `${t.id} ${t.title} [${t.status ?? t.state ?? ''}]`).join('\n'));
