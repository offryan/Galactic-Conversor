// Planilhas, dados estruturados e contatos. Tudo roda no navegador.
import { carregarModulo, nomeSaida, lerTexto, blobDeTexto, blobCsv } from "../util.js";

const URL_PAPAPARSE = "https://cdn.jsdelivr.net/npm/papaparse@5.4.1/+esm";
const URL_XLSX = "https://cdn.sheetjs.com/xlsx-0.20.3/package/xlsx.mjs";
const URL_YAML = "https://cdn.jsdelivr.net/npm/js-yaml@4.1.0/+esm";
const URL_XML = "https://cdn.jsdelivr.net/npm/fast-xml-parser@4.5.1/+esm";

const TIPO_XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

// ---------- Opções reutilizadas ----------

const opcaoSeparador = {
    id: "separador",
    rotulo: "Separador do CSV",
    tipo: "lista",
    padrao: ";",
    itens: [
        { valor: ";", rotulo: "Ponto e vírgula (Excel em português)" },
        { valor: ",", rotulo: "Vírgula (padrão internacional)" }
    ]
};

const opcaoAchatar = {
    id: "achatar",
    rotulo: "Abrir campos aninhados em colunas (ex.: endereco.cidade)",
    tipo: "marcar",
    padrao: true
};

// ---------- Funções de tabela (também usadas pelo api.js) ----------

async function papa() {
    return (await carregarModulo(URL_PAPAPARSE)).default;
}

async function xlsx() {
    return carregarModulo(URL_XLSX);
}

/** Lê um CSV (separador detectado sozinho) e devolve uma lista de objetos. */
export async function lerCsv(texto, delimitador = "") {
    const Papa = await papa();
    const resultado = Papa.parse(texto.replace(/^\uFEFF/, ""), {
        header: true,
        skipEmptyLines: "greedy",
        delimiter: delimitador
    });
    if (!resultado.meta.fields || resultado.meta.fields.length === 0) {
        throw new Error("não encontrei colunas nesse arquivo. A primeira linha precisa ter os nomes das colunas.");
    }
    return resultado.data;
}

/** Todas as colunas, na ordem em que aparecem pela primeira vez. */
function colunasDe(linhas) {
    const colunas = new Set();
    for (const linha of linhas) Object.keys(linha).forEach((c) => colunas.add(c));
    return [...colunas];
}

/** { a: { b: 1 }, c: [1, 2] } -> { "a.b": 1, c: "[1,2]" } */
function achatar(objeto, prefixo = "", saida = {}) {
    for (const [chave, valor] of Object.entries(objeto)) {
        const nome = prefixo ? `${prefixo}.${chave}` : chave;
        if (valor && typeof valor === "object" && !Array.isArray(valor) && !(valor instanceof Date)) {
            achatar(valor, nome, saida);
        } else {
            saida[nome] = valor;
        }
    }
    return saida;
}

/** Valores que não são texto nem número viram texto, para caberem numa célula. */
function celula(valor) {
    if (valor === null || valor === undefined) return "";
    if (typeof valor === "object") return JSON.stringify(valor);
    return valor;
}

/** Converte o que veio de um JSON em linhas de tabela. */
export function jsonParaLinhas(dados, deveAchatar = true) {
    let lista = dados;
    if (!Array.isArray(lista)) {
        // { "clientes": [ ... ] } -> usa a lista de dentro
        const listas = lista && typeof lista === "object" ? Object.values(lista).filter(Array.isArray) : [];
        lista = listas.length === 1 ? listas[0] : [lista];
    }
    return lista.map((item) => {
        const objeto = item && typeof item === "object" && !Array.isArray(item) ? item : { valor: item };
        const plano = deveAchatar ? achatar(objeto) : objeto;
        return Object.fromEntries(Object.entries(plano).map(([c, v]) => [c, celula(v)]));
    });
}

export async function linhasParaCsv(linhas, separador = ";") {
    const Papa = await papa();
    return Papa.unparse(linhas, { delimiter: separador, columns: colunasDe(linhas), newline: "\r\n" });
}

/** Gera um .xlsx. abas: [{ nome, linhas }] */
export async function linhasParaXlsx(abas) {
    const XLSX = await xlsx();
    const livro = XLSX.utils.book_new();
    for (const { nome, linhas } of abas) {
        const planilha = XLSX.utils.json_to_sheet(linhas, { header: colunasDe(linhas) });
        // nome de aba: até 31 caracteres e sem : \ / ? * [ ]
        XLSX.utils.book_append_sheet(livro, planilha, (nome || "Dados").replace(/[:\\/?*[\]]/g, " ").slice(0, 31));
    }
    const bytes = XLSX.write(livro, { type: "array", bookType: "xlsx", compression: true });
    return new Blob([bytes], { type: TIPO_XLSX });
}

/** Lê todas as abas de um .xlsx/.xls/.ods: [{ nome, linhas }] */
async function lerPlanilha(arquivo) {
    const XLSX = await xlsx();
    let livro;
    try {
        livro = XLSX.read(await arquivo.arrayBuffer(), { cellDates: true });
    } catch {
        throw new Error("não consegui abrir essa planilha. Confira se o arquivo não está corrompido ou protegido por senha.");
    }
    return livro.SheetNames.map((nome) => ({
        nome,
        linhas: XLSX.utils.sheet_to_json(livro.Sheets[nome], { defval: "", raw: false, dateNF: "yyyy-mm-dd" })
    })).filter((aba) => aba.linhas.length > 0);
}

async function lerJson(arquivo) {
    const texto = (await lerTexto(arquivo)).replace(/^\uFEFF/, "");
    try {
        return JSON.parse(texto);
    } catch (erro) {
        throw new Error(`o arquivo não é um JSON válido (${erro.message}).`);
    }
}

function exigirLinhas(linhas) {
    if (linhas.length === 0) throw new Error("o arquivo não tem nenhuma linha de dados.");
    return linhas;
}

// ---------- Contatos (vCard) ----------

/** Desfaz o quoted-printable dos vCards antigos (Android exporta assim). */
function decodificarQp(texto) {
    const limpo = texto.replace(/=\r?\n/g, "");
    const codificador = new TextEncoder();
    const bytes = [];
    for (let i = 0; i < limpo.length; ) {
        if (limpo[i] === "=" && /^[0-9A-F]{2}$/i.test(limpo.slice(i + 1, i + 3))) {
            bytes.push(parseInt(limpo.slice(i + 1, i + 3), 16));
            i += 3;
        } else {
            const ponto = limpo.codePointAt(i);
            const passo = ponto > 0xffff ? 2 : 1;
            bytes.push(...codificador.encode(limpo.slice(i, i + passo)));
            i += passo;
        }
    }
    return new TextDecoder("utf-8").decode(new Uint8Array(bytes));
}

function desescapar(valor) {
    return valor.replace(/\\([nN,;:\\])/g, (_, c) => (c === "n" || c === "N" ? "\n" : c));
}

/** Divide um campo composto do vCard por ";" sem quebrar "\;" escapado. */
function dividirVcf(valor) {
    const partes = [];
    let atual = "";
    for (let i = 0; i < valor.length; i++) {
        if (valor[i] === "\\" && i + 1 < valor.length) {
            atual += valor[i] + valor[i + 1];
            i++;
        } else if (valor[i] === ";") {
            partes.push(atual);
            atual = "";
        } else {
            atual += valor[i];
        }
    }
    partes.push(atual);
    return partes;
}

/** Lê um .vcf e devolve uma linha por contato. */
export function lerVcf(texto) {
    // linhas que começam com espaço continuam a anterior
    const brutas = texto.replace(/\r?\n[ \t]/g, "").split(/\r?\n/);
    // no quoted-printable, a linha que termina em "=" continua na próxima
    const linhas = [];
    for (let i = 0; i < brutas.length; i++) {
        let linha = brutas[i];
        const cabeca = linha.slice(0, Math.max(linha.indexOf(":"), 0)).toUpperCase();
        if (cabeca.includes("QUOTED-PRINTABLE")) {
            while (linha.endsWith("=") && i + 1 < brutas.length) linha += "\n" + brutas[++i];
        }
        linhas.push(linha);
    }

    const contatos = [];
    let atual = null;
    for (const linha of linhas) {
        const pos = linha.indexOf(":");
        if (pos < 0) continue;
        const cabeca = linha.slice(0, pos);
        let valor = linha.slice(pos + 1);
        const [nomeBruto, ...parametros] = cabeca.split(";");
        const nome = nomeBruto.replace(/^item\d+\./i, "").toUpperCase();
        const params = parametros.join(";").toUpperCase();

        if (nome === "BEGIN" && valor.trim().toUpperCase() === "VCARD") {
            atual = { telefones: [], emails: [], enderecos: [] };
            continue;
        }
        if (!atual) continue;
        if (nome === "END") {
            contatos.push(atual);
            atual = null;
            continue;
        }

        if (params.includes("QUOTED-PRINTABLE")) valor = decodificarQp(valor);
        valor = valor.trim();
        const tipos = [...params.matchAll(/TYPE=([^;:]+)/g)]
            .flatMap((m) => m[1].replace(/^"|"$/g, "").split(","))
            .map((t) => t.trim())
            .filter((t) => t && t !== "PREF" && t !== "VOICE");
        const rotulo = tipos[0] || "";

        switch (nome) {
            case "FN": atual.nome = desescapar(valor); break;
            case "N": {
                const [sobrenome, primeiro, meio] = dividirVcf(valor).map(desescapar);
                atual.nomeN = [primeiro, meio, sobrenome].filter(Boolean).join(" ");
                break;
            }
            case "TEL": atual.telefones.push(rotulo ? `${valor} (${rotulo.toLowerCase()})` : valor); break;
            case "EMAIL": atual.emails.push(valor); break;
            case "ORG": atual.empresa = dividirVcf(valor).map(desescapar).filter(Boolean).join(" - "); break;
            case "TITLE": atual.cargo = desescapar(valor); break;
            case "ADR": atual.enderecos.push(dividirVcf(valor).map(desescapar).filter(Boolean).join(", ")); break;
            case "BDAY": atual.aniversario = valor; break;
            case "URL": atual.site = desescapar(valor); break;
            case "NOTE": atual.observacoes = desescapar(valor); break;
        }
    }

    return contatos.map((c) => ({
        Nome: c.nome || c.nomeN || "",
        Telefones: c.telefones.join(" | "),
        "E-mails": c.emails.join(" | "),
        Empresa: c.empresa || "",
        Cargo: c.cargo || "",
        Endereço: c.enderecos.join(" | "),
        Aniversário: c.aniversario || "",
        Site: c.site || "",
        Observações: c.observacoes || ""
    }));
}

/** Acha a coluna da planilha que corresponde a um campo do contato. */
function acharColuna(colunas, nomes) {
    const normalizar = (s) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");
    const alvo = nomes.map(normalizar);
    return colunas.find((c) => alvo.includes(normalizar(c))) || colunas.find((c) => alvo.some((a) => normalizar(c).startsWith(a)));
}

function escaparVcf(valor) {
    return String(valor).replace(/\\/g, "\\\\").replace(/\r?\n/g, "\\n").replace(/([,;])/g, "\\$1");
}

export function linhasParaVcf(linhas) {
    const colunas = colunasDe(linhas);
    const col = {
        nome: acharColuna(colunas, ["nome", "name", "fullname", "nomecompleto", "fn", "contato"]),
        telefone: acharColuna(colunas, ["telefone", "telefones", "celular", "phone", "mobile", "tel", "fone", "whatsapp"]),
        email: acharColuna(colunas, ["email", "emails", "mail", "correio"]),
        empresa: acharColuna(colunas, ["empresa", "organizacao", "company", "org", "organization"]),
        cargo: acharColuna(colunas, ["cargo", "funcao", "title", "jobtitle"]),
        observacoes: acharColuna(colunas, ["observacoes", "observacao", "notas", "notes", "note", "obs"])
    };
    if (!col.nome && !col.telefone && !col.email) {
        throw new Error("não achei colunas de nome, telefone ou e-mail. Use cabeçalhos como Nome, Telefone e E-mail.");
    }

    const cartoes = linhas.map((linha) => {
        const nome = col.nome ? String(linha[col.nome] || "").trim() : "";
        const partes = ["BEGIN:VCARD", "VERSION:3.0"];
        partes.push(`FN:${escaparVcf(nome || "Sem nome")}`);
        partes.push(`N:;${escaparVcf(nome)};;;`);
        const separar = (v) => String(v || "").split(/\s*[|/]\s*/).map((x) => x.replace(/\s*\([^()]*\)$/, "").trim()).filter(Boolean);
        if (col.telefone) separar(linha[col.telefone]).forEach((t) => partes.push(`TEL;TYPE=CELL:${escaparVcf(t)}`));
        if (col.email) separar(linha[col.email]).forEach((e) => partes.push(`EMAIL;TYPE=INTERNET:${escaparVcf(e)}`));
        if (col.empresa && linha[col.empresa]) partes.push(`ORG:${escaparVcf(linha[col.empresa])}`);
        if (col.cargo && linha[col.cargo]) partes.push(`TITLE:${escaparVcf(linha[col.cargo])}`);
        if (col.observacoes && linha[col.observacoes]) partes.push(`NOTE:${escaparVcf(linha[col.observacoes])}`);
        partes.push("END:VCARD");
        return partes.join("\r\n");
    });
    return cartoes.join("\r\n") + "\r\n";
}

async function lerContatos(arquivo) {
    const contatos = lerVcf(await lerTexto(arquivo));
    if (contatos.length === 0) throw new Error("não encontrei nenhum contato nesse arquivo .vcf.");
    return contatos;
}

// ---------- Catálogo ----------

const ACEITA_CSV = ".csv,text/csv";
const ACEITA_JSON = ".json,application/json";
const ACEITA_PLANILHA = ".xlsx,.xls,.ods";
const ACEITA_VCF = ".vcf,.vcard,text/vcard";

export const conversoes = [
    {
        id: "csv-json", categoria: "dados", de: "CSV", para: "JSON", aceita: ACEITA_CSV, multiplos: true,
        descricao: "Planilha em CSV vira uma lista de objetos JSON, pronta para sistemas e APIs.",
        converter: async ([arquivo]) => {
            const linhas = exigirLinhas(await lerCsv(await lerTexto(arquivo)));
            return [{ nome: nomeSaida(arquivo.name, "json"), blob: blobDeTexto(JSON.stringify(linhas, null, 2), "application/json") }];
        }
    },
    {
        id: "json-csv", categoria: "dados", de: "JSON", para: "CSV", aceita: ACEITA_JSON, multiplos: true,
        descricao: "Lista de objetos JSON vira uma planilha CSV, uma linha por item.",
        opcoes: [opcaoSeparador, opcaoAchatar],
        converter: async ([arquivo], opcoes) => {
            const linhas = exigirLinhas(jsonParaLinhas(await lerJson(arquivo), opcoes.achatar));
            return [{ nome: nomeSaida(arquivo.name, "csv"), blob: blobCsv(await linhasParaCsv(linhas, opcoes.separador)) }];
        }
    },
    {
        id: "csv-xlsx", categoria: "dados", de: "CSV", para: "XLSX", aceita: ACEITA_CSV, multiplos: true,
        descricao: "Abre o CSV direto no Excel, sem problema de acento nem de separador.",
        termos: "excel planilha",
        converter: async ([arquivo]) => {
            const linhas = exigirLinhas(await lerCsv(await lerTexto(arquivo)));
            return [{ nome: nomeSaida(arquivo.name, "xlsx"), blob: await linhasParaXlsx([{ nome: "Dados", linhas }]) }];
        }
    },
    {
        id: "xlsx-csv", categoria: "dados", de: "XLSX", para: "CSV", aceita: ACEITA_PLANILHA, multiplos: true,
        descricao: "Planilha do Excel (ou LibreOffice) em CSV. Cada aba vira um arquivo.",
        termos: "excel xls ods planilha",
        opcoes: [opcaoSeparador],
        converter: async ([arquivo], opcoes) => {
            const abas = await lerPlanilha(arquivo);
            if (abas.length === 0) throw new Error("a planilha está vazia.");
            const base = arquivo.name.replace(/\.[^.]+$/, "");
            return Promise.all(abas.map(async (aba) => ({
                nome: abas.length > 1 ? `${base} - ${aba.nome}.csv` : `${base}.csv`,
                blob: blobCsv(await linhasParaCsv(aba.linhas, opcoes.separador))
            })));
        }
    },
    {
        id: "xlsx-json", categoria: "dados", de: "XLSX", para: "JSON", aceita: ACEITA_PLANILHA, multiplos: true,
        descricao: "Planilha do Excel em JSON. Com várias abas, cada uma vira uma lista.",
        termos: "excel xls ods planilha",
        converter: async ([arquivo]) => {
            const abas = await lerPlanilha(arquivo);
            if (abas.length === 0) throw new Error("a planilha está vazia.");
            const dados = abas.length === 1 ? abas[0].linhas : Object.fromEntries(abas.map((a) => [a.nome, a.linhas]));
            return [{ nome: nomeSaida(arquivo.name, "json"), blob: blobDeTexto(JSON.stringify(dados, null, 2), "application/json") }];
        }
    },
    {
        id: "json-xlsx", categoria: "dados", de: "JSON", para: "XLSX", aceita: ACEITA_JSON, multiplos: true,
        descricao: "Lista de objetos JSON vira uma planilha do Excel.",
        termos: "excel planilha",
        opcoes: [opcaoAchatar],
        converter: async ([arquivo], opcoes) => {
            const linhas = exigirLinhas(jsonParaLinhas(await lerJson(arquivo), opcoes.achatar));
            return [{ nome: nomeSaida(arquivo.name, "xlsx"), blob: await linhasParaXlsx([{ nome: "Dados", linhas }]) }];
        }
    },
    {
        id: "json-yaml", categoria: "dados", de: "JSON", para: "YAML", aceita: ACEITA_JSON, multiplos: true,
        descricao: "JSON em YAML, o formato de arquivos de configuração (Docker, CI, Kubernetes).",
        termos: "yml config",
        converter: async ([arquivo]) => {
            const { dump } = await carregarModulo(URL_YAML);
            const texto = dump(await lerJson(arquivo), { lineWidth: -1, noRefs: true });
            return [{ nome: nomeSaida(arquivo.name, "yaml"), blob: blobDeTexto(texto, "application/yaml") }];
        }
    },
    {
        id: "yaml-json", categoria: "dados", de: "YAML", para: "JSON", aceita: ".yaml,.yml", multiplos: true,
        descricao: "Arquivo de configuração YAML em JSON.",
        termos: "yml config",
        converter: async ([arquivo]) => {
            const { loadAll } = await carregarModulo(URL_YAML);
            let documentos;
            try {
                documentos = loadAll(await lerTexto(arquivo)).filter((d) => d !== undefined);
            } catch (erro) {
                throw new Error(`o arquivo não é um YAML válido (${erro.reason || erro.message}).`);
            }
            if (documentos.length === 0) throw new Error("o arquivo YAML está vazio.");
            const dados = documentos.length === 1 ? documentos[0] : documentos;
            return [{ nome: nomeSaida(arquivo.name, "json"), blob: blobDeTexto(JSON.stringify(dados, null, 2), "application/json") }];
        }
    },
    {
        id: "xml-json", categoria: "dados", de: "XML", para: "JSON", aceita: ".xml,text/xml,application/xml", multiplos: true,
        descricao: "XML (notas fiscais, feeds, exportações de sistemas) em JSON.",
        termos: "nfe nota fiscal rss",
        converter: async ([arquivo]) => {
            const { XMLParser, XMLValidator } = await carregarModulo(URL_XML);
            const texto = await lerTexto(arquivo);
            const valido = XMLValidator.validate(texto);
            if (valido !== true) throw new Error(`o XML tem um erro na linha ${valido.err.line}: ${valido.err.msg}`);
            const dados = new XMLParser({ ignoreAttributes: false, ignoreDeclaration: true, ignorePiTags: true, attributeNamePrefix: "@", parseTagValue: false }).parse(texto);
            return [{ nome: nomeSaida(arquivo.name, "json"), blob: blobDeTexto(JSON.stringify(dados, null, 2), "application/json") }];
        }
    },
    {
        id: "json-xml", categoria: "dados", de: "JSON", para: "XML", aceita: ACEITA_JSON, multiplos: true,
        descricao: "JSON em XML. Listas viram elementos <item> repetidos.",
        converter: async ([arquivo]) => {
            const { XMLBuilder } = await carregarModulo(URL_XML);
            let dados = await lerJson(arquivo);
            // o XML precisa de um único elemento raiz
            if (Array.isArray(dados)) dados = { dados: { item: dados } };
            else if (!dados || typeof dados !== "object" || Object.keys(dados).length !== 1) dados = { dados };
            const xml = new XMLBuilder({ format: true, ignoreAttributes: false, attributeNamePrefix: "@", indentBy: "  " }).build(dados);
            return [{ nome: nomeSaida(arquivo.name, "xml"), blob: blobDeTexto(`<?xml version="1.0" encoding="UTF-8"?>\n${xml}`, "application/xml") }];
        }
    },
    {
        id: "tsv-csv", categoria: "dados", de: "TSV", para: "CSV", aceita: ".tsv,.tab,.txt,text/tab-separated-values", multiplos: true,
        descricao: "Texto separado por tabulação (copiado de planilhas e bancos) em CSV.",
        opcoes: [opcaoSeparador],
        converter: async ([arquivo], opcoes) => {
            const linhas = exigirLinhas(await lerCsv(await lerTexto(arquivo), "\t"));
            return [{ nome: nomeSaida(arquivo.name, "csv"), blob: blobCsv(await linhasParaCsv(linhas, opcoes.separador)) }];
        }
    },
    {
        id: "csv-csv", categoria: "dados", de: "CSV", para: "CSV (Excel BR)", aceita: ACEITA_CSV, multiplos: true,
        descricao: "Arruma CSV que abre tudo numa coluna só ou com acentos quebrados no Excel em português.",
        termos: "excel separador ponto e virgula acento",
        opcoes: [opcaoSeparador],
        converter: async ([arquivo], opcoes) => {
            const linhas = exigirLinhas(await lerCsv(await lerTexto(arquivo)));
            return [{ nome: nomeSaida(arquivo.name, "csv"), blob: blobCsv(await linhasParaCsv(linhas, opcoes.separador)) }];
        }
    },
    {
        id: "vcf-csv", categoria: "contatos", de: "VCF", para: "CSV", aceita: ACEITA_VCF, multiplos: true,
        descricao: "Contatos exportados do Google, iPhone ou Android em planilha CSV.",
        termos: "vcard agenda telefone",
        opcoes: [opcaoSeparador],
        converter: async ([arquivo], opcoes) => {
            const contatos = await lerContatos(arquivo);
            return [{ nome: nomeSaida(arquivo.name, "csv"), blob: blobCsv(await linhasParaCsv(contatos, opcoes.separador)) }];
        }
    },
    {
        id: "vcf-xlsx", categoria: "contatos", de: "VCF", para: "XLSX", aceita: ACEITA_VCF, multiplos: true,
        descricao: "Contatos do celular direto numa planilha do Excel.",
        termos: "vcard agenda telefone excel",
        converter: async ([arquivo]) => {
            const contatos = await lerContatos(arquivo);
            return [{ nome: nomeSaida(arquivo.name, "xlsx"), blob: await linhasParaXlsx([{ nome: "Contatos", linhas: contatos }]) }];
        }
    },
    {
        id: "vcf-json", categoria: "contatos", de: "VCF", para: "JSON", aceita: ACEITA_VCF, multiplos: true,
        descricao: "Contatos do celular em JSON, para importar em sistemas.",
        termos: "vcard agenda telefone",
        converter: async ([arquivo]) => {
            const contatos = await lerContatos(arquivo);
            return [{ nome: nomeSaida(arquivo.name, "json"), blob: blobDeTexto(JSON.stringify(contatos, null, 2), "application/json") }];
        }
    },
    {
        id: "csv-vcf", categoria: "contatos", de: "CSV", para: "VCF", aceita: ACEITA_CSV, multiplos: true,
        descricao: "Planilha com Nome, Telefone e E-mail vira um .vcf para importar no celular.",
        termos: "vcard agenda telefone importar",
        converter: async ([arquivo]) => {
            const linhas = exigirLinhas(await lerCsv(await lerTexto(arquivo)));
            return [{ nome: nomeSaida(arquivo.name, "vcf"), blob: blobDeTexto(linhasParaVcf(linhas), "text/vcard") }];
        }
    },
    {
        id: "xlsx-vcf", categoria: "contatos", de: "XLSX", para: "VCF", aceita: ACEITA_PLANILHA, multiplos: true,
        descricao: "Planilha do Excel com os contatos vira um .vcf para importar no celular.",
        termos: "vcard agenda telefone importar excel",
        converter: async ([arquivo]) => {
            const [aba] = await lerPlanilha(arquivo);
            if (!aba) throw new Error("a planilha está vazia.");
            return [{ nome: nomeSaida(arquivo.name, "vcf"), blob: blobDeTexto(linhasParaVcf(aba.linhas), "text/vcard") }];
        }
    }
];
