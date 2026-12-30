import { describe, it, expect } from "vitest";
import { colunasObra, colunasAlteradas, diferencaItens, obraDoBanco, emailDaMatricula, criarApi } from "./supabase-api.js";

const linha = {
  id: 7, id_legado: "101", nome: "A", valor: "10.50", aditivo_valor: "0.00", aditivo_dias: 0, prazo_dias: 10,
  inicio: "2026-01-01", prazo_final: "2026-01-10", status: "andamento", progresso: 0, versao: 1, vistoria_realizada: false,
  pendencias: [{ id: 1, id_legado: "5", tipo: null, texto: "p", prioridade: "media", concluida: false }],
  atualizacoes: [{ id: 2, id_legado: "8", texto: "velha", data: "2026-01-01" }, { id: 3, id_legado: "9", texto: "nova", data: "2026-02-01" }],
  eventos: [{ id: 4, id_legado: "11", observacao: null, evento_periodos: [{ inicio: "2026-03-01T08:00:00", fim: null }] }],
};

describe("conversão banco <-> app", () => {
  it("usa o id antigo e ordena atualizações da mais nova para a mais antiga", () => {
    const o = obraDoBanco(linha);
    expect(o.id).toBe(101);
    expect(o.prazo).toBe("2026-01-10");
    expect(o.aditivoDias).toBe("");
    expect(o.atualizacoes.map((a) => a.id)).toEqual([9, 8]);
    expect(o.eventos[0].periodos).toEqual([{ inicio: "2026-03-01T08:00", fim: "" }]);
  });
  it("não vê alteração quando o app só troca o tipo dos campos", () => {
    const o = obraDoBanco(linha);
    expect(colunasAlteradas(o, { ...o, prazoDias: "10", aditivoDias: "" })).toEqual({});
    expect(colunasAlteradas(o, { ...o, progresso: "30" })).toEqual({ progresso: 30 });
  });
  it("campos vazios viram null", () => {
    expect(colunasObra({ nome: "x", inicio: "", prazoDias: "" })).toMatchObject({ inicio: null, prazo_dias: null, aditivo_dias: 0 });
  });
  it("aponta só itens novos, alterados e removidos", () => {
    const r = diferencaItens([{ id: 1, t: "a" }, { id: 2, t: "b" }], [{ id: 1, t: "a" }, { id: 3, t: "c" }]);
    expect(r).toEqual({ gravar: [{ id: 3, t: "c" }], remover: ["2"] });
  });
  it("monta o e-mail interno da matrícula", () => {
    expect(emailDaMatricula(" C028269 ")).toBe("c028269@diario-obra.local");
  });
});

function falso(respostas) {
  const pedidos = [];
  const mem = new Map([["s", JSON.stringify({ access: "a", refresh: "r", uid: "u" })]]);
  const armazenamento = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v), removeItem: (k) => mem.delete(k) };
  const fetchFn = async (url, o) => {
    pedidos.push({ metodo: o.method, url: url.replace("http://x", ""), corpo: o.body && JSON.parse(o.body) });
    const [status, corpo] = respostas(o.method, url) || [200, []];
    return { ok: status < 300, status, text: async () => JSON.stringify(corpo), json: async () => corpo };
  };
  return { api: criarApi({ url: "http://x", chave: "k", armazenamento, chaveSessao: "s", fetchFn }), pedidos };
}

describe("gravação", () => {
  const servidor = (m, u) => (u.includes("obras?select=*") ? [200, [linha]] : m === "PATCH" ? [200, [{ prazo_final: "2026-01-10" }]] : [200, []]);

  it("envia só a pendência nova, sem regravar a obra", async () => {
    const { api, pedidos } = falso(servidor);
    const { obras } = await api.chamar({ action: "load" });
    pedidos.length = 0;
    const o = obras[0];
    o.pendencias.push({ id: 6, texto: "outra", prioridade: "alta", concluida: false });
    await api.chamar({ action: "saveOne", obra: o });
    expect(pedidos).toHaveLength(1);
    expect(pedidos[0].corpo).toEqual([{ obra_id: 7, id_legado: "6", tipo: null, texto: "outra", prioridade: "alta", concluida: false }]);
  });

  it("duas gravações seguidas não repetem o item", async () => {
    const { api, pedidos } = falso(servidor);
    const { obras } = await api.chamar({ action: "load" });
    pedidos.length = 0;
    obras[0].progresso = 50;
    await Promise.all([api.chamar({ action: "saveOne", obra: obras[0] }), api.chamar({ action: "saveOne", obra: obras[0] })]);
    expect(pedidos.filter((p) => p.metodo === "PATCH")).toHaveLength(1);
  });

  it("recusa do banco vira resposta com erro", async () => {
    const { api } = falso((m, u) => (m === "PATCH" ? [403, { message: "negado" }] : servidor(m, u)));
    const { obras } = await api.chamar({ action: "load" });
    obras[0].progresso = 50;
    expect(await api.chamar({ action: "saveOne", obra: obras[0] })).toEqual({ success: false, error: "negado" });
  });
});
