/** Lado del icono que se guarda: de sobra para 96 px en pantallas 2x y ligero para la base de datos. */
const SIDE = 256;

export const IMAGE_ACCEPT = "image/png,image/jpeg,image/svg+xml,image/webp,image/gif,image/x-icon,image/vnd.microsoft.icon,.ico";

export function readFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(new Error("No se pudo leer el archivo"));
    r.readAsDataURL(file);
  });
}

/** Encaja la imagen en un cuadrado de 256 px (sin recortar, fondo transparente) y la devuelve como PNG. */
export function toSquarePng(src: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      // Un SVG sin tamaño propio llega con 0 × 0: se dibuja a tamaño completo.
      const w = img.naturalWidth || SIDE;
      const h = img.naturalHeight || SIDE;
      const scale = Math.min(SIDE / w, SIDE / h);
      const dw = w * scale;
      const dh = h * scale;
      const canvas = document.createElement("canvas");
      canvas.width = SIDE;
      canvas.height = SIDE;
      const ctx = canvas.getContext("2d");
      if (!ctx) return reject(new Error("No se pudo preparar la imagen"));
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(img, (SIDE - dw) / 2, (SIDE - dh) / 2, dw, dh);
      resolve(canvas.toDataURL("image/png"));
    };
    img.onerror = () => reject(new Error("Ese archivo no es una imagen que se pueda usar"));
    img.src = src;
  });
}
