export async function rpc(method,params={}){
 const response=await fetch('http://localhost:5786/rpc',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({method,params})})
 const json=await response.json()
 if(!json.ok) throw Error(method+" "+JSON.stringify(json.error))
 return json
}
