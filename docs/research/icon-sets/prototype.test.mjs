// Run with node --test docs/research/icon-sets/prototype.test.mjs from the Liner Code checkout.
import test from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { applyOps, outline, stamp } from "../../../engine/src/canvas-html.ts"
import { crc32 } from "node:zlib"

const source = readFileSync(new URL("index.html",import.meta.url),"utf8")
const part = id => source.split('<script id="'+id+'">')[1].split('</script>')[0]
// Read the local prototype's two pure scripts. The reply is always parsed as JSON.
const {art,checkBatch,draw,zip} = new Function(part("geometry")+part("art")+";return {art,checkBatch,draw,zip}")()
const style = {cap:"round",weight:1.5,color:"#87c4ff"}
const batch = (...icons) => JSON.stringify({icons})

test("All the sample drawings fit the model contract, including redraws with the original id.",()=>{
  assert.equal(art.length,20)
  for (const x of art) assert.deepEqual(checkBatch(batch(x),[x.id]),[x])
  assert.deepEqual(checkBatch(batch(...art.slice(0,9))),art.slice(0,9))
  assert.throws(()=>checkBatch(batch(...art.slice(0,10))))
  assert.throws(()=>checkBatch(batch(art[0],art[0])))
  assert.throws(()=>checkBatch(batch(art[1]),[art[0].id]))
})

test("Unknown fields, markup, path errors, unsafe names and oversized batches stay out of the preview.",()=>{
  for(const field of [{foo:3},{id:"../home"},{id:"a\"><img"},{ink:"M2 3L4 5\" onload=alert()"},
    {ink:"M1 2L4 25"},{ink:"M1 2L17 2 3"},{ink:"M2 2Q3 3"},{ink:"M1 2Z"},{ink:"M2 2L3 3ZL6 6"},
    {ink:"M1.2.3 1L1 2"},{ink:"M2 2"+"L3 3".repeat(96)},{accent:"M1 2L3 4"},{ink:"<svg/>"}])
    assert.throws(()=>checkBatch(batch({...art[0],...field})))
  assert.throws(()=>checkBatch(" ".repeat(32769)+batch(art[0])))
  assert.throws(()=>checkBatch('{"icons":[],"style":{}}'))
})

test("Editing the shared style changes the wrapper and can hide the accent without losing geometry.",()=>{
  const x=art[0], old=JSON.stringify(x)
  const v=draw(x,{...style,color:"none",weight:2,cap:"square"},16)
  assert.match(v,/stroke-width="2" stroke-linecap="square"/)
  assert.match(v,/width="16" height="16" viewBox="0 0 24 24"/)
  assert(!v.includes(x.accent))
  assert(v.includes(x.ink))
  assert.equal(JSON.stringify(x),old)
})

test("Liner sees the icon as one layer. Insert, replace and both undos preserve the rest of the frame.",()=>{
  const start=stamp('<!doctype html><html><body><div data-l="station"><span data-l="name">Harbour</span></div></body></html>').html
  for(const icon of art){
    const add=applyOps(start,[{into:"station",before:"name",insert:draw(icon,style)}])
    assert.equal(add.ids.length,1)
    const [id]=add.ids
    const first=outline(add.html).children[0].children[0]
    assert.equal(first.id,id)
    assert.equal(first.kind,"image")
    assert.deepEqual(first.children,[])
    const swap=applyOps(add.html,[{id,html:draw(art[2],style)}])
    assert.equal(outline(swap.html).children[0].children[0].id,id)
    assert.equal(applyOps(swap.html,swap.undo).html,add.html)
    assert.equal(applyOps(add.html,add.undo).html,start)
  }
})

test("Export of the three new icons contains exactly three independently readable SVG entries.",()=>{
  const files=art.slice(12,15).map(x=>[x.id+".svg",draw(x,style)])
  const z=Buffer.from(zip(files))
  let pos=0
  for(const [name,svg] of files){
    assert.equal(z.readUInt32LE(pos),0x04034b50)
    const size=z.readUInt32LE(pos+18), n=z.readUInt16LE(pos+26)
    assert.equal(z.readUInt32LE(pos+14),crc32(svg))
    pos+=30
    assert.equal(z.toString("utf8",pos,pos+n),name)
    pos+=n
    assert.equal(z.toString("utf8",pos,pos+size),svg)
    pos+=size
  }
  assert.equal(z.readUInt32LE(pos),0x02014b50)
  assert.equal(z.readUInt32LE(z.length-22),0x06054b50)
  assert.equal(z.readUInt16LE(z.length-12),files.length)
  assert.equal(z.readUInt32LE(z.length-6),pos)
})
