import { AdapterError } from "../staging/config.mjs";

export const documentSizeLimit = 2 * 1024 * 1024;
export const documentTypes = Object.freeze({
  txt: "text/plain",
  pdf: "application/pdf",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
});

const pdf = Buffer.from("%PDF-");
const png = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const jpeg = Buffer.from([255, 216, 255]);

export function validateDocumentBytes(bytes, type) {
  const value = Buffer.from(bytes);
  if (!value.length || value.length > documentSizeLimit)
    throw new AdapterError("LOCAL_DOCUMENT_INVALID", 400);
  if (type === documentTypes.txt) {
    const plain = value.toString("utf8");
    if (!plain.includes("\0") && Buffer.from(plain).equals(value)) return value;
  } else if (
    type === documentTypes.pdf &&
    value.subarray(0, pdf.length).equals(pdf) &&
    value.subarray(-1024).toString("ascii").trimEnd().endsWith("%%EOF")
  )
    return value;
  else if (
    type === documentTypes.png &&
    value.subarray(0, png.length).equals(png) &&
    value.length >= 45 &&
    value.toString("ascii", 12, 16) === "IHDR" &&
    value.toString("ascii", value.length - 8, value.length - 4) === "IEND"
  )
    return value;
  else if (
    type === documentTypes.jpg &&
    value.subarray(0, jpeg.length).equals(jpeg) &&
    value.length >= 8 &&
    value.at(-2) === 255 &&
    value.at(-1) === 217
  )
    return value;
  throw new AdapterError("LOCAL_DOCUMENT_INVALID", 400);
}

export function decodeDocument(name, input) {
  const match = /\.(txt|pdf|png|jpe?g)$/i.exec(name);
  if (!match || match.index === 0 || /[\u0000-\u001f\u007f/\\]/.test(name))
    throw new AdapterError("LOCAL_DOCUMENT_INVALID", 400);
  const contentType = documentTypes[match[1].toLowerCase()];
  if (contentType === documentTypes.txt && typeof input?.content === "string")
    return {
      bytes: validateDocumentBytes(Buffer.from(input.content), contentType),
      contentType,
    };
  const encoded = input?.contentBase64;
  if (
    typeof encoded !== "string" ||
    encoded.length > Math.ceil(documentSizeLimit / 3) * 4 ||
    encoded.length % 4 !== 0
  )
    throw new AdapterError("LOCAL_DOCUMENT_INVALID", 400);
  const bytes = Buffer.from(encoded, "base64");
  if (bytes.toString("base64") !== encoded)
    throw new AdapterError("LOCAL_DOCUMENT_INVALID", 400);
  return { bytes: validateDocumentBytes(bytes, contentType), contentType };
}
