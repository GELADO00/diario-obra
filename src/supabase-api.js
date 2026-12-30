/**
 * Camada de acesso ao Supabase. Mantém as mesmas "ações" que o app já usava com
 * o Apps Script, para que as telas não precisem mudar.
 *
 * Cada gravação envia só o que mudou em relação à última versão conhecida, de
 * modo que duas pessoas mexendo em itens diferentes não se sobrescrevem.
 */
const DOMINIO = "@diario-obra.local";

const nulo = (v) => (v === "" || v === undefined || v === null ? null : v);
const inteiro = (v) => (nulo(v) === null ? null : parseInt(v, 10));
const lista = (v) => (Array.isArray(v) ? v : []);
const mesmo = (a, b) => JSON.stringify(a) === JSON.stringify(b);

export function emailDaMatricula(matricula) {
  return String(matricula).trim().toLowerCase() + DOMINIO;
}

/** Objeto do app -> colunas da tabela obras (sem responsavel_id). */
export function colunasObra(o) {
  return {
    nome: o.nome || "",
    objeto: nulo(o.objeto),
    instrumento: nulo(o.instrumento),
    id_ged: nulo(o.idGed),
    fiscal: nulo(o.fiscal),
    responsavel: nulo(o.responsavel),
    fornecedor: nulo(o.fornecedor),
    valor: Number(o.valor) || 0,
    aditivo_valor: Number(o.aditivoValor) || 0,
    inicio: nulo(o.inicio),
    prazo_dias: inteiro(o.prazoDias),
    aditivo_dias: inteiro(o.aditivoDias) || 0,
    status: o.status || "andamento",
    status_original: nulo(o.statusOriginal),
    progresso: inteiro(o.progresso) || 0,
    link_pasta: nulo(o.linkPasta),
    vistoria_realizada: Boolean(o.vistoriaRealizada),
    vistoria_data: nulo(o.vistoriaData),
    data_finalizacao: nulo(o.dataFinalizacao),
    id_termo_recebimento: nulo(o.idTermoRecebimento),
  };
}

export function colunasAlteradas(antes, depois) {
  const a = colunasObra(antes);
  const d = colunasObra(depois);
  return Object.fromEntries(Object.entries(d).filter(([k, v]) => !mesmo(a[k], v)));
}

/** Itens novos ou alterados, e chaves dos itens removidos. */
export function diferencaItens(antes, depois, chave = "id") {
  const anteriores = new Map(lista(antes).map((i) => [String(i[chave]), i]));
  const atuais = new Set(lista(depois).map((i) => String(i[chave])));
  return {
    gravar: lista(depois).filter((i) => !mesmo(anteriores.get(String(i[chave])), i)),
    remover: [...anteriores.keys()].filter((k) => !atuais.has(k)),
  };
}

const idApp = (linha) => Number(linha.id_legado ?? linha.id);
const porId = (a, b) => idApp(a) - idApp(b);

/** Linha do banco (com itens embutidos) -> objeto que o app já conhece. */
export function obraDoBanco(r) {
  return {
    id: idApp(r),
    nome: r.nome,
    objeto: r.objeto || "",
    fiscal: r.fiscal || "",
    fornecedor: r.fornecedor || "",
    responsavel: r.responsavel || "",
    instrumento: r.instrumento || "",
    idGed: r.id_ged || "",
    valor: Number(r.valor) || 0,
    aditivoValor: Number(r.aditivo_valor) || 0,
    inicio: r.inicio || "",
    prazoDias: r.prazo_dias ?? "",
    aditivoDias: r.aditivo_dias || "",
    prazo: r.prazo_final || "",
    status: r.status,
    statusOriginal: r.status_original || "",
    progresso: r.progresso,
    versao: r.versao,
    linkPasta: r.link_pasta || "",
    vistoriaRealizada: r.vistoria_realizada,
    vistoriaData: r.vistoria_data || "",
    dataFinalizacao: r.data_finalizacao || "",
    idTermoRecebimento: r.id_termo_recebimento || "",
    pendencias: lista(r.pendencias).sort(porId).map((p) => ({
      id: idApp(p), tipo: p.tipo || undefined, texto: p.texto,
      prioridade: p.prioridade, concluida: p.concluida,
    })),
    atualizacoes: lista(r.atualizacoes)
      .sort((a, b) => b.data.localeCompare(a.data) || porId(b, a))
      .map((a) => ({ id: idApp(a), texto: a.texto, data: a.data })),
    avisos: lista(r.avisos_obra).sort(porId).map((a) => ({
      id: idApp(a), texto: a.texto, data: a.data, tipo: a.tipo,
    })),
    comentariosQuinzenais: lista(r.comentarios_quinzenais)
      .map((c) => ({ data: c.quinzena, texto: c.texto }))
      .sort((a, b) => a.data.localeCompare(b.data)),
    eventos: lista(r.eventos).sort(porId).map((e) => ({
      id: idApp(e),
      obs: e.observacao || "",
      periodos: lista(e.evento_periodos)
        .sort((a, b) => a.inicio.localeCompare(b.inicio))
        .map((p) => ({ inicio: p.inicio.slice(0, 16), fim: p.fim ? p.fim.slice(0, 16) : "" })),
    })),
  };
}

const COLECOES = [
  { campo: "pendencias", tabela: "pendencias", linha: (p) => ({ id_legado: String(p.id), tipo: nulo(p.tipo), texto: p.texto, prioridade: p.prioridade || "media", concluida: Boolean(p.concluida) }) },
  { campo: "atualizacoes", tabela: "atualizacoes", linha: (a) => ({ id_legado: String(a.id), texto: a.texto, data: a.data }) },
  { campo: "avisos", tabela: "avisos_obra", linha: (a) => ({ id_legado: String(a.id), tipo: a.tipo || "info", texto: a.texto, data: a.data }) },
  { campo: "comentariosQuinzenais", tabela: "comentarios_quinzenais", chave: "data", coluna: "quinzena", linha: (c) => ({ quinzena: c.data, texto: c.texto }) },
];

export function criarApi({ url, chave, armazenamento, chaveSessao, fetchFn = (...a) => fetch(...a) }) {
  let sessao = null;
  try { sessao = JSON.parse(armazenamento.getItem(chaveSessao)); } catch (e) { sessao = null; }

  const conhecidas = new Map(); // id do app -> { dbId, obra }
  const filas = new Map(); // id do app -> gravação em andamento
  let perfis = [];

  function guardarSessao(s) {
    sessao = s;
    if (s) armazenamento.setItem(chaveSessao, JSON.stringify(s));
    else armazenamento.removeItem(chaveSessao);
  }

  async function autenticar(tipo, corpo) {
    const r = await fetchFn(`${url}/auth/v1/token?grant_type=${tipo}`, {
      method: "POST",
      headers: { apikey: chave, "Content-Type": "application/json" },
      body: JSON.stringify(corpo),
    });
    const dados = await r.json().catch(() => ({}));
    if (r.status >= 500 || r.status === 429) throw new Error("Servidor indisponível");
    if (!r.ok) return null;
    guardarSessao({ access: dados.access_token, refresh: dados.refresh_token, uid: dados.user.id, trocarSenha: !dados.user.user_metadata?.senha_trocada });
    return sessao;
  }

  async function pedir(caminho, { metodo = "GET", corpo, preferir } = {}, renovar = true) {
    if (!sessao) throw new Error("Sessão encerrada. Entre novamente.");
    const headers = { apikey: chave, Authorization: `Bearer ${sessao.access}`, "Content-Type": "application/json" };
    if (preferir) headers.Prefer = preferir;
    const r = await fetchFn(url + caminho, { method: metodo, headers, body: corpo ? JSON.stringify(corpo) : undefined });
    if (r.status === 401 && renovar && (await autenticar("refresh_token", { refresh_token: sessao.refresh }))) {
      return pedir(caminho, { metodo, corpo, preferir }, false);
    }
    const texto = await r.text();
    const dados = texto ? JSON.parse(texto) : null;
    if (!r.ok) {
      const erro = new Error(dados?.message || dados?.msg || `Erro ${r.status}`);
      erro.doBanco = r.status < 500;
      throw erro;
    }
    return dados;
  }

  const rest = (caminho, opcoes) => pedir("/rest/v1/" + caminho, opcoes);

  async function carregarPerfis() {
    perfis = await rest("perfis?select=id,nome,perfil,matricula");
    return perfis;
  }

  function perfilResponsavel(nome) {
    const alvo = String(nome || "").trim().toUpperCase();
    return perfis.find((p) => p.nome.toUpperCase() === alvo && (p.perfil === "TECNICO" || p.perfil === "ADM"));
  }

  async function idDaObra(idDoApp) {
    const c = conhecidas.get(Number(idDoApp));
    return c ? c.dbId : null;
  }

  async function gravarObra(o) {
    let c = conhecidas.get(o.id);
    let prazo;
    if (!c) {
      const corpo = { ...colunasObra(o), id_legado: String(o.id), responsavel_id: perfilResponsavel(o.responsavel)?.id ?? null };
      const [nova] = await rest("obras?select=id,prazo_final", { metodo: "POST", corpo, preferir: "return=representation" });
      c = { dbId: nova.id, obra: { ...o, pendencias: [], atualizacoes: [], avisos: [], comentariosQuinzenais: [], eventos: [] } };
      conhecidas.set(o.id, c);
      prazo = nova.prazo_final;
    } else {
      const corpo = colunasAlteradas(c.obra, o);
      if ("responsavel" in corpo) corpo.responsavel_id = perfilResponsavel(corpo.responsavel)?.id ?? null;
      if (Object.keys(corpo).length) {
        const linhas = await rest(`obras?id=eq.${c.dbId}&select=prazo_final`, { metodo: "PATCH", corpo, preferir: "return=representation" });
        if (!linhas.length) return { success: false, error: "sem permissão ou obra apagada" };
        prazo = linhas[0].prazo_final;
        const { pendencias, atualizacoes, avisos, comentariosQuinzenais, eventos } = c.obra;
        c.obra = { ...o, pendencias, atualizacoes, avisos, comentariosQuinzenais, eventos };
      }
    }

    for (const col of COLECOES) {
      const coluna = col.coluna || "id_legado";
      const { gravar, remover } = diferencaItens(c.obra[col.campo], o[col.campo], col.chave);
      if (gravar.length) {
        await rest(`${col.tabela}?on_conflict=obra_id,${coluna}`, {
          metodo: "POST",
          corpo: gravar.map((i) => ({ obra_id: c.dbId, ...col.linha(i) })),
          preferir: "resolution=merge-duplicates,return=minimal",
        });
      }
      if (remover.length) {
        await rest(`${col.tabela}?obra_id=eq.${c.dbId}&${coluna}=in.(${remover.map(encodeURIComponent).join(",")})`, { metodo: "DELETE" });
      }
      c.obra[col.campo] = lista(o[col.campo]);
    }

    const ev = diferencaItens(c.obra.eventos, o.eventos);
    for (const e of ev.gravar) {
      const [linha] = await rest("eventos?on_conflict=obra_id,id_legado&select=id", {
        metodo: "POST",
        corpo: { obra_id: c.dbId, id_legado: String(e.id), observacao: nulo(e.obs) },
        preferir: "resolution=merge-duplicates,return=representation",
      });
      await rest(`evento_periodos?evento_id=eq.${linha.id}`, { metodo: "DELETE" });
      const periodos = lista(e.periodos).map((p) => ({ evento_id: linha.id, inicio: p.inicio, fim: nulo(p.fim) }));
      if (periodos.length) await rest("evento_periodos", { metodo: "POST", corpo: periodos });
    }
    if (ev.remover.length) {
      await rest(`eventos?obra_id=eq.${c.dbId}&id_legado=in.(${ev.remover.map(encodeURIComponent).join(",")})`, { metodo: "DELETE" });
    }
    c.obra.eventos = lista(o.eventos);
    return { success: true, prazo };
  }

  const acoes = {
    async login({ matricula, senha }) {
      const s = await autenticar("password", { email: emailDaMatricula(matricula), password: senha });
      if (!s) return { success: false, error: "Matrícula ou senha incorretos." };
      await carregarPerfis();
      const eu = perfis.find((p) => p.id === s.uid);
      if (!eu) { guardarSessao(null); return { success: false, error: "Usuário sem acesso." }; }
      return { success: true, nome: eu.nome, perfil: eu.perfil, trocarSenha: s.trocarSenha };
    },

    async load() {
      await carregarPerfis();
      const linhas = [];
      const LOTE = 500;
      for (let de = 0; ; de += LOTE) {
        const parte = await rest(`obras?select=*,pendencias(*),atualizacoes(*),avisos_obra(*),comentarios_quinzenais(*),eventos(*,evento_periodos(*))&order=id&limit=${LOTE}&offset=${de}`);
        linhas.push(...parte);
        if (parte.length < LOTE) break;
      }
      conhecidas.clear();
      const obras = linhas.map((r) => {
        const o = obraDoBanco(r);
        conhecidas.set(o.id, { dbId: r.id, obra: structuredClone(o) });
        return o;
      });
      return { success: true, obras };
    },

    async saveOne({ obra }) {
      const copia = structuredClone(obra);
      // Uma gravação por vez em cada obra, para não duplicar itens.
      const anterior = filas.get(copia.id) || Promise.resolve();
      const atual = anterior.catch(() => {}).then(() => gravarObra(copia));
      filas.set(copia.id, atual);
      return atual;
    },

    async deleteObra({ id }) {
      const dbId = await idDaObra(id);
      const linhas = dbId ? await rest(`obras?id=eq.${dbId}&select=id`, { metodo: "DELETE", preferir: "return=representation" }) : [];
      if (!linhas.length) return { success: false, error: "Não foi possível apagar." };
      conhecidas.delete(Number(id));
      return { success: true };
    },

    async loadFornecedores() {
      const linhas = await rest("fornecedores?select=*&order=nome");
      return {
        success: true,
        fornecedores: linhas.map((f) => ({
          id: f.id_legado || String(f.id), nome: f.nome, cnpj: f.cnpj || "", endereco: f.endereco || "",
          contatoNome: f.contato_nome || "", contatoTel: f.contato_telefone || "", contatoEmail: f.contato_email || "",
        })),
      };
    },

    async saveFornecedor({ fornecedor }) {
      const f = typeof fornecedor === "string" ? JSON.parse(fornecedor) : fornecedor;
      await rest("fornecedores?on_conflict=id_legado", {
        metodo: "POST",
        preferir: "resolution=merge-duplicates,return=minimal",
        corpo: {
          id_legado: String(f.id), nome: f.nome, cnpj: nulo(f.cnpj), endereco: nulo(f.endereco),
          contato_nome: nulo(f.contatoNome), contato_telefone: nulo(f.contatoTel), contato_email: nulo(f.contatoEmail),
        },
      });
      return { success: true };
    },

    async deleteFornecedor({ id }) {
      const linhas = await rest(`fornecedores?id_legado=eq.${encodeURIComponent(id)}&select=id`, { metodo: "DELETE", preferir: "return=representation" });
      return { success: linhas.length > 0 };
    },

    async loadAvisos() {
      const linhas = await rest("notificacoes?select=id,tipo,mensagem,lido,criado_em,obra:obras(id_legado,nome),dest:perfis!destinatario_id(nome),rem:perfis!remetente_id(nome)&order=lido.asc,criado_em.desc&limit=1000");
      return {
        success: true,
        avisos: linhas.map((n) => ({
          id: String(n.id), destinatario: (n.dest?.nome || "").toUpperCase(), tipo: n.tipo, mensagem: n.mensagem,
          obraId: n.obra?.id_legado || "", obraNome: n.obra?.nome || "", data: n.criado_em, lido: n.lido,
          remetente: n.rem?.nome || "Sistema",
        })),
      };
    },

    async criarAviso(p) {
      if (!perfis.length) await carregarPerfis();
      const dest = perfilResponsavel(p.destinatario);
      if (!dest) return { success: false, error: "Destinatário sem usuário." };
      await rest("notificacoes", {
        metodo: "POST",
        corpo: { destinatario_id: dest.id, tipo: p.tipo, mensagem: p.mensagem, obra_id: await idDaObra(p.obraId) },
      });
      return { success: true };
    },

    async marcarLido({ id }) {
      await rest(`notificacoes?id=eq.${encodeURIComponent(id)}`, { metodo: "PATCH", corpo: { lido: true } });
      return { success: true };
    },

    async marcarTodosLidos() {
      await rest(`notificacoes?destinatario_id=eq.${sessao.uid}&lido=eq.false`, { metodo: "PATCH", corpo: { lido: true } });
      return { success: true };
    },
  };

  return {
    async chamar({ action, ...params }) {
      try {
        return await acoes[action](params);
      } catch (e) {
        // Recusa do banco volta como resposta; falha de rede sobe como exceção.
        if (e.doBanco) return { success: false, error: e.message };
        throw e;
      }
    },
    async trocarSenha(nova) {
      await pedir("/auth/v1/user", { metodo: "PUT", corpo: { password: nova, data: { senha_trocada: true } } });
      guardarSessao({ ...sessao, trocarSenha: false });
    },
    precisaTrocarSenha: () => Boolean(sessao?.trocarSenha),
    temSessao: () => Boolean(sessao),
    sair() { conhecidas.clear(); guardarSessao(null); },
  };
}
