/** A file's bytes as base64, as every call that hands the engine a file takes them. */
export const fileData = (f: File) =>
  new Promise<string>((ok, no) => {
    const r = new FileReader();
    r.onload = () => ok(String(r.result).split(",", 2)[1] ?? "");
    r.onerror = () => no(new Error(`“${f.name}” couldn't be read.`));
    r.readAsDataURL(f);
  });
