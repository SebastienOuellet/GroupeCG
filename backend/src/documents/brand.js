import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

/**
 * Normes graphiques Groupe CG Déneigement (cahier de normes, décembre 2026) :
 * bleu nuit #001a70 (Pantone 2748c) et gris acier #888b8d (Pantone 423c),
 * police Poppins pour tout texte d'accompagnement. Le logo ne se recolore pas,
 * ne se déforme pas et garde son dégagement minimum.
 */
export const BRAND_COLORS = {
  primary: "#001a70",
  steel: "#888b8d",
  /** Texte courant : gris anthracite (le gris acier est trop pâle pour du texte long). */
  text: "#2b2e33",
  /** Texte secondaire (étiquettes) : gris acier assombri pour rester lisible. */
  muted: "#63666a",
  line: "#d6d8dc",
  /** Teinte très pâle du bleu nuit pour les fonds de tableau. */
  tint: "#eef0f7"
};

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ASSETS_DIR = path.resolve(__dirname, "../../assets");

export const BRAND_ASSETS = {
  logoPdf: path.join(ASSETS_DIR, "brand/logo.png"),
  logoEmail: path.join(ASSETS_DIR, "brand/logo-courriel.png")
};

const POPPINS = {
  regular: "Poppins-Regular.ttf",
  medium: "Poppins-Medium.ttf",
  semibold: "Poppins-SemiBold.ttf",
  bold: "Poppins-Bold.ttf"
};

/** Polices standard de pdfkit, en repli si un fichier Poppins manque. */
const FALLBACK = { regular: "Helvetica", medium: "Helvetica", semibold: "Helvetica-Bold", bold: "Helvetica-Bold" };

/**
 * Enregistre Poppins dans un document pdfkit et renvoie les noms à passer à doc.font().
 * @param {PDFKit.PDFDocument} doc
 * @returns {{ regular: string, medium: string, semibold: string, bold: string }}
 */
export const registerBrandFonts = (doc) => {
  const fonts = {};
  for (const [weight, file] of Object.entries(POPPINS)) {
    const fontPath = path.join(ASSETS_DIR, "fonts", file);
    if (fs.existsSync(fontPath)) {
      const name = `Poppins-${weight}`;
      doc.registerFont(name, fontPath);
      fonts[weight] = name;
    } else {
      fonts[weight] = FALLBACK[weight];
    }
  }
  return fonts;
};
