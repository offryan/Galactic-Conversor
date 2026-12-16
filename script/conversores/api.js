// E-mails (MBOX) e agendas (ICS): a leitura do arquivo é feita pela ConversorAPI (FastAPI no Render).
// A API devolve os dados; o CSV, o XLSX e o JSON finais são montados aqui, com separador e acentos que o Excel entende.
import { nomeSaida, blobDeTexto, blobCsv } from "../util.js";
import { lerCsv, jsonParaLinhas, linhasParaCsv, linhasParaXlsx } from "./dados.js";

const API_BASE = "https://conversorapi.onrender.com";

let acordando = null;

/** O plano gratuito do Render "dorme" sem uso: um toque antecipado ganha tempo enquanto o usuário escolhe o arquivo. */
export function acordarApi() {
    if (!acordando) {
        acordando = fetch(`${API_BASE}/docs`, { mode: "no-cors", cache: "no-store" }).catch(() => {
            acordando = null;
        });
    }
    return acordando;
}

/** Cabeçalhos de e-mail como "=?UTF-8?B?QcOnw6Nv?=" (RFC 2047) viram texto legível: "Ação". */
export function decodificarCabecalho(texto) {
    if (typeof texto !== "string" || !texto.includes("=?")) return texto;
    const palavra = /=\?([^?]+)\?([BbQq])\?([^?]*)\?=/g;
    return texto
        .replace(/(\?=)\s+(?==\?)/g, "$1") // espaço entre duas palavras codificadas não conta
        .replace(palavra, (inteiro, charset, codificacao, dado) => {
            try {
                let bytes;
                if (codificacao.toUpperCase() === "B") {
                    bytes = Uint8Array.from(atob(dado), (c) => c.charCodeAt(0));
                } else {
                    const s = dado.replace(/_/g, " ");
                    const lista = [];
                    for (let i = 0; i < s.length; i++) {
                        if (s[i] === "=" && /^[0-9A-F]{2}$/i.test(s.substr(i + 1, 2))) {
                            lista.push(parseInt(s.substr(i + 1, 2), 16));
                            i += 2;
                        } else {
                            lista.push(s.charCodeAt(i) & 0xff);
                        }
                    }
                    bytes = new Uint8Array(lista);
                }
                return new TextDecoder(charset.split("*")[0].toLowerCase()).decode(bytes);
            } catch {
                return inteiro;
            }
        });
}

/**
 * MBOX vai como CSV (a API quebra no JSON quando o assunto tem acento);
 * ICS vai como JSON (a API quebra no CSV quando a agenda não tem eventos).
 */
async function pedirLinhas(arquivo, origem, progresso) {
    const destinoApi = origem === "MBOX" ? "CSV" : "JSON";
    const formulario = new FormData();
    formulario.append("file", arquivo);
    formulario.append("origem", origem);
    formulario.append("destino", destinoApi);

    progresso("Enviando para o servidor...");
    const aviso = setTimeout(() => progresso("Acordando o servidor, pode levar até 1 minuto..."), 5000);
    let resposta;
    try {
        resposta = await fetch(`${API_BASE}/convert`, { method: "POST", body: formulario });
    } catch {
        throw new Error("não foi possível falar com o servidor. Verifique a internet e tente de novo.");
    } finally {
        clearTimeout(aviso);
    }

    const tipo = resposta.headers.get("content-type") || "";
    // Em caso de erro a API responde um JSON {"erro": "..."} em vez do arquivo
    if (!resposta.ok || tipo.includes("application/json")) {
        const corpo = tipo.includes("application/json") ? await resposta.json().catch(() => ({})) : {};
        const mensagem = String(corpo.erro || corpo.detail || "");
        // a API devolve o erro do Python; "list index out of range" quer dizer arquivo sem itens
        if (/index out of range/i.test(mensagem)) throw new Error(semItens(origem));
        throw new Error(mensagem || "não foi possível converter o arquivo.");
    }

    const texto = await resposta.text();
    let linhas;
    try {
        linhas = destinoApi === "CSV" ? await lerCsv(texto, ",") : jsonParaLinhas(JSON.parse(texto));
    } catch {
        throw new Error("o servidor devolveu uma resposta inesperada. Tente de novo em instantes.");
    }
    // a API escreve "None" quando o campo não existe
    return linhas.map((linha) => Object.fromEntries(Object.entries(linha).map(([c, v]) =>
        [c, v === "None" ? "" : decodificarCabecalho(v)])));
}

function semItens(origem) {
    return origem === "ICS" ? "não encontrei eventos nessa agenda." : "não encontrei e-mails nesse arquivo.";
}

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

function criar(origem, destino, extra) {
    const ext = origem.toLowerCase();
    const destinoMin = destino.toLowerCase();
    return {
        id: `${ext}-${destinoMin}`,
        categoria: "email-agenda",
        de: origem,
        para: destino,
        aceita: `.${ext}`,
        multiplos: true,
        usaServidor: true,
        opcoes: destino === "CSV" ? [opcaoSeparador] : undefined,
        ...extra,
        converter: async ([arquivo], opcoes, progresso) => {
            const linhas = await pedirLinhas(arquivo, origem, progresso);
            if (linhas.length === 0) throw new Error(semItens(origem));
            progresso("Montando o arquivo...");
            if (destino === "JSON") {
                return [{ nome: nomeSaida(arquivo.name, "json"), blob: blobDeTexto(JSON.stringify(linhas, null, 2), "application/json") }];
            }
            if (destino === "CSV") {
                return [{ nome: nomeSaida(arquivo.name, "csv"), blob: blobCsv(await linhasParaCsv(linhas, opcoes.separador)) }];
            }
            const aba = origem === "ICS" ? "Eventos" : "E-mails";
            return [{ nome: nomeSaida(arquivo.name, "xlsx"), blob: await linhasParaXlsx([{ nome: aba, linhas }]) }];
        }
    };
}

const MBOX = { descricao: "Caixa de e-mail exportada (Gmail, Thunderbird): remetente, destinatário, assunto e data.", termos: "email gmail thunderbird takeout" };
const ICS = { descricao: "Agenda do Google Agenda ou do Outlook: título, início, fim, local e descrição.", termos: "calendario agenda google outlook eventos ical" };

export const conversoes = [
    criar("MBOX", "CSV", { ...MBOX }),
    criar("MBOX", "XLSX", { ...MBOX, termos: MBOX.termos + " excel" }),
    criar("MBOX", "JSON", { ...MBOX }),
    criar("ICS", "CSV", { ...ICS }),
    criar("ICS", "XLSX", { ...ICS, termos: ICS.termos + " excel" }),
    criar("ICS", "JSON", { ...ICS })
];
