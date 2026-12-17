// Opt-in real provider experiment. Run from the checkout with one or more existing model refs.
// Each ref requests two small batches. Only original sample geometry is sent.
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { Store } from "../../../engine/src/store.ts";
import { providers, Runtime } from "../../../engine/src/runtime.ts";
import { designCtx, rpc as canvasRpc } from "../../../engine/src/canvas.ts";
import { rpc } from "../../../engine/src/icon-sets.ts";
import { iconDefault, splitModel } from "../../../contracts/src/index.ts";

const root = mkdtempSync(join(tmpdir(),"liner-icon-study-"));
const store = new Store(join(root,"home"));
const cwd = join(root,"project");
mkdirSync(cwd);
store.putProject({id:"test",name:"Sample",path:cwd,git:false,createdAt:1});
const ctx = designCtx(store);
const file = (await canvasRpc(()=>ctx)["canvas.create"]({cwd,title:"Tide guide"})).id;
const rt = new Runtime(store,process.env);
const api = rpc(()=>ctx,rt);
console.log("Isolated study folder",root);
const repeat = process.argv.includes("--repeat");
for (const model of process.argv.slice(2).filter(x=>x!=="--repeat")) {
  const {provider} = splitModel(model);
  const tool = await providers[provider].detect(process.env);
  rt.providerInfo = [tool];
  console.log(provider,tool.available,tool.signedIn,tool.models.slice(0,4).map(m=>m.id));
  const slug = model.replace(/[^a-z0-9.-]/gi,"_");
  let references = repeat ? JSON.parse(readFileSync(new URL("./runs/"+slug+"-sailboat.json",import.meta.url),"utf8")).drawings : [];
  for (const subjects of [["sailboat","lighthouse","anchor"],["ferry","binoculars","flag"]].slice(repeat ? 1 : 0)) {
    const start = Date.now();
    const brief = {subjects, description:"Nautical wayfinding for a tide guide. Bold simple silhouettes. Use a small sky blue accent in every icon.", style:iconDefault,references};
    try {
      const drawings = await api["icons.draw"]({cwd,file,model,call:"test",brief});
      const result = {model,ms:Date.now()-start,brief,drawings};
      writeFileSync(join(root,slug+"-"+(repeat ? "repeat" : subjects[0])+".json"),JSON.stringify(result,null,2));
      console.log(model,subjects,result.ms,drawings.map(d=>[d.id,d.ink.length,d.accent.length]));
      references = drawings;
    } catch (e) {
      console.log("Failed",model,subjects,e.message.slice(0,300));
      break;
    }
  }
}
ctx.close();
