import {
  buildGivingInfo,
  buildGivingResponse,
  buildPixPayload,
  crc16ccitt,
  normalizePixKey,
} from "./giving";

describe("giving (contribuição)", () => {
  it("calcula o CRC16 do exemplo oficial do BACEN", () => {
    const body =
      "00020126580014br.gov.bcb.pix0136123e4567-e12b-12d1-a456-426655440000" +
      "5204000053039865802BR5913Fulano de Tal6008BRASILIA62070503***6304";
    expect(crc16ccitt(body)).toBe("1D3D");
  });

  it("gera BR Code estático com nome e cidade sem acentos", () => {
    const payload = buildPixPayload({
      key: "contato@igreja.org",
      receiverName: "Igreja Batista Esperança Viva do Brasil",
      city: "São José dos Pinhais",
    });
    expect(payload.startsWith("000201")).toBe(true);
    expect(payload).toContain("0014br.gov.bcb.pix0118contato@igreja.org");
    expect(payload).toContain("5924IGREJA BATISTA ESPERANCA6015");
    expect(payload).toContain("6015SAO JOSE DOS PI6207");
    expect(payload).toContain("62070503***6304");
    const crc = payload.slice(-4);
    expect(crc16ccitt(payload.slice(0, -4))).toBe(crc);
  });

  it("normaliza chaves por tipo", () => {
    expect(normalizePixKey("123.456.789-09", "CPF")).toBe("12345678909");
    expect(normalizePixKey("(51) 99999-8888", "PHONE")).toBe("+5551999998888");
    expect(normalizePixKey("+55 51 99999-8888", "PHONE")).toBe("+5551999998888");
    expect(normalizePixKey(" Contato@Igreja.ORG ", "EMAIL")).toBe("contato@igreja.org");
  });

  it("retorna objeto vazio e desativado quando nada foi salvo", () => {
    expect(buildGivingInfo(null)).toEqual({
      enabled: false,
      message: null,
      verse: null,
      pix: null,
      bank: null,
      otherInfo: null,
    });
    expect(buildGivingResponse(null, "Igreja").pixPayload).toBeNull();
  });

  it("usa o nome e a cidade da igreja quando o recebedor não foi informado", () => {
    const res = buildGivingResponse(
      { enabled: true, pix: { key: "12345678000199", keyType: "CNPJ" } },
      "Igreja Central",
      "Curitiba",
    );
    expect(res.pix?.key).toBe("12345678000199");
    expect(res.pixPayload).toContain("5914IGREJA CENTRAL");
    expect(res.pixPayload).toContain("6008CURITIBA");
  });
});
