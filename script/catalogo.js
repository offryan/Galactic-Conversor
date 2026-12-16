// Junta as conversões de todos os módulos e define as categorias exibidas.
import { conversoes as apiConversoes } from "./conversores/api.js";
import { conversoes as dados } from "./conversores/dados.js";
import { conversoes as imagens } from "./conversores/imagens.js";
import { conversoes as documentos } from "./conversores/documentos.js";
import { conversoes as audio } from "./conversores/audio.js";

// Ícones no estilo traço (24x24), desenhados com stroke="currentColor"
export const categorias = [
    {
        id: "imagens", nome: "Imagens", cor: "#f472b6",
        icone: '<rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="9" cy="9" r="2"/><path d="m21 15-4.5-4.5L5 21"/>'
    },
    {
        id: "documentos", nome: "Documentos", cor: "#fb923c",
        icone: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M9 13h6M9 17h6"/>'
    },
    {
        id: "dados", nome: "Planilhas e dados", cor: "#34d399",
        icone: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18M3 15h18M9 3v18"/>'
    },
    {
        id: "audio-video", nome: "Áudio e vídeo", cor: "#a78bfa",
        icone: '<path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>'
    },
    {
        id: "contatos", nome: "Contatos", cor: "#38bdf8",
        icone: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>'
    },
    {
        id: "email-agenda", nome: "E-mail e agenda", cor: "#facc15",
        icone: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/>'
    }
];

export const conversoes = [...imagens, ...documentos, ...dados, ...audio, ...apiConversoes];

// Ids repetidos quebrariam o link direto (#id): avisa no console de quem estiver mexendo no código
const vistos = new Set();
for (const c of conversoes) {
    if (vistos.has(c.id)) console.warn(`Conversão com id repetido: ${c.id}`);
    vistos.add(c.id);
}

export function categoria(id) {
    return categorias.find((c) => c.id === id);
}

/** Texto usado na busca: "png jpg png para jpg imagens foto ..." sem acentos. */
export function textoDeBusca(conversao) {
    const cat = categoria(conversao.categoria);
    return normalizar([
        conversao.de, conversao.para, `${conversao.de} para ${conversao.para}`, `${conversao.de} ${conversao.para}`,
        conversao.descricao, conversao.termos || "", cat ? cat.nome : ""
    ].join(" "));
}

export function normalizar(texto) {
    return texto.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}
