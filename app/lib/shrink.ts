const MAX_SIDE = 2000;

export async function shrink(file: File): Promise<File> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const png = file.type === "image/png";
  if (
    scale === 1 &&
    file.size < 2_500_000 &&
    ["image/jpeg", "image/png", "image/webp"].includes(file.type)
  )
    return file;
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas
    .getContext("2d")!
    .drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  const type = png ? "image/png" : "image/jpeg";
  const blob = await new Promise<Blob | null>((done) =>
    canvas.toBlob(done, type, 0.86),
  );
  if (!blob) throw Error("Photo illisible.");
  return new File(
    [blob],
    file.name.replace(/\.\w+$/, png ? ".png" : ".jpg"),
    { type },
  );
}
