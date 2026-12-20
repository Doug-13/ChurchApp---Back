// src/churches/giving.ts
// Informações de contribuição da igreja (dízimos e ofertas).
// Apenas exibição: o app mostra os dados e o membro paga no app do próprio banco.

export const PIX_KEY_TYPES = ["CPF", "CNPJ", "EMAIL", "PHONE", "RANDOM"] as const;
export type PixKeyType = (typeof PIX_KEY_TYPES)[number];

export const BANK_ACCOUNT_TYPES = ["CORRENTE", "POUPANCA"] as const;
export type BankAccountType = (typeof BANK_ACCOUNT_TYPES)[number];

export interface GivingInfo {
  enabled: boolean;
  message: string | null;
  verse: string | null;
  pix: {
    key: string;
    keyType: PixKeyType;
    receiverName: string | null;
    city: string | null;
  } | null;
  bank: {
    bankName: string | null;
    bankCode: string | null;
    agency: string | null;
    account: string | null;
    accountType: BankAccountType | null;
    holderName: string | null;
    holderDocument: string | null;
  } | null;
  otherInfo: string | null;
}

export interface GivingResponse extends GivingInfo {
  /** Código "PIX copia e cola" (BR Code estático), usado também no QR code. */
  pixPayload: string | null;
}

function str(v: unknown, max = 500): string | null {
  if (typeof v !== "string") return null;
  const t = v.trim();
  return t ? t.slice(0, max) : null;
}

function digits(v: string) {
  return v.replace(/\D+/g, "");
}

/** Normaliza a chave PIX conforme o tipo (formato esperado pelo BR Code). */
export function normalizePixKey(key: string, type: PixKeyType): string {
  const k = key.trim();
  switch (type) {
    case "CPF":
    case "CNPJ":
      return digits(k);
    case "EMAIL":
      return k.toLowerCase();
    case "PHONE": {
      const d = digits(k);
      if (k.startsWith("+")) return `+${d}`;
      // Sem DDI: assume Brasil
      return d.startsWith("55") && d.length >= 12 ? `+${d}` : `+55${d}`;
    }
    default:
      return k;
  }
}

/** Converte o JSON salvo no banco em um objeto completo e seguro. */
export function buildGivingInfo(raw: unknown): GivingInfo {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, any>;
  const pixRaw = (r.pix && typeof r.pix === "object" ? r.pix : {}) as Record<string, any>;
  const bankRaw = (r.bank && typeof r.bank === "object" ? r.bank : {}) as Record<string, any>;

  const keyType: PixKeyType = PIX_KEY_TYPES.includes(pixRaw.keyType)
    ? pixRaw.keyType
    : "RANDOM";
  const key = str(pixRaw.key, 77);

  const bank = {
    bankName: str(bankRaw.bankName, 80),
    bankCode: str(bankRaw.bankCode, 10),
    agency: str(bankRaw.agency, 20),
    account: str(bankRaw.account, 30),
    accountType: BANK_ACCOUNT_TYPES.includes(bankRaw.accountType)
      ? (bankRaw.accountType as BankAccountType)
      : null,
    holderName: str(bankRaw.holderName, 120),
    holderDocument: str(bankRaw.holderDocument, 30),
  };
  const hasBank = !!(bank.bankName || bank.agency || bank.account);

  return {
    enabled: r.enabled === true,
    message: str(r.message, 600),
    verse: str(r.verse, 300),
    pix: key
      ? {
          key: normalizePixKey(key, keyType),
          keyType,
          receiverName: str(pixRaw.receiverName, 120),
          city: str(pixRaw.city, 60),
        }
      : null,
    bank: hasBank ? bank : null,
    otherInfo: str(r.otherInfo, 1000),
  };
}

// ─── BR Code (PIX copia e cola, estático) ────────────────────────────────────
// Especificação: Manual de Padrões para Iniciação do Pix (BACEN), formato EMV.

function emv(id: string, value: string) {
  return `${id}${String(value.length).padStart(2, "0")}${value}`;
}

/** Remove acentos e caracteres fora do conjunto permitido; corta no limite. */
function sanitizeEmvText(v: string, max: number) {
  return v
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^A-Za-z0-9 .\-]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .toUpperCase()
    .slice(0, max)
    .trim();
}

export function crc16ccitt(payload: string): string {
  let crc = 0xffff;
  for (let i = 0; i < payload.length; i++) {
    crc ^= payload.charCodeAt(i) << 8;
    for (let b = 0; b < 8; b++) {
      crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, "0");
}

export function buildPixPayload(params: {
  key: string;
  receiverName: string;
  city: string;
}): string {
  const name = sanitizeEmvText(params.receiverName, 25) || "IGREJA";
  const city = sanitizeEmvText(params.city, 15) || "BRASIL";

  const merchantAccount =
    emv("00", "br.gov.bcb.pix") + emv("01", params.key);

  const body =
    emv("00", "01") +
    emv("26", merchantAccount) +
    emv("52", "0000") +
    emv("53", "986") +
    emv("58", "BR") +
    emv("59", name) +
    emv("60", city) +
    emv("62", emv("05", "***")) +
    "6304";

  return body + crc16ccitt(body);
}

export function buildGivingResponse(raw: unknown, churchName: string, churchCity?: string | null): GivingResponse {
  const info = buildGivingInfo(raw);
  const pixPayload = info.pix
    ? buildPixPayload({
        key: info.pix.key,
        receiverName: info.pix.receiverName || churchName,
        city: info.pix.city || churchCity || "",
      })
    : null;
  return { ...info, pixPayload };
}
