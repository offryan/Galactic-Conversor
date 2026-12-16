// Conversões de imagem: tudo feito no navegador com canvas.
import { carregarScript, nomeSaida } from "../util.js";

const URL_HEIC = "https://cdn.jsdelivr.net/npm/heic2any@0.0.4/dist/heic2any.min.js";
const LIMITE_BYTES = 100 * 1024 * 1024;

const MIME = { jpg: "image/jpeg", png: "image/png", webp: "image/webp" };

const opcaoTamanho = {
    id: "largura", rotulo: "Largura máxima", tipo: "lista", padrao: "original",
    itens: [
        { valor: "original", rotulo: "Tamanho original" },
        { valor: "1920", rotulo: "1920 px" },
        { valor: "1280", rotulo: "1280 px" },
        { valor: "800", rotulo: "800 px" }
    ]
};
const opcaoQualidade = { id: "qualidade", rotulo: "Qualidade", tipo: "faixa", min: 0.5, max: 1, passo: 0.05, padrao: 0.9 };

/** Abre o arquivo como algo desenhável no canvas. Devolve { fonte, largura, altura, liberar }. */
async function abrirImagem(arquivo, ehHeic) {
    if (arquivo.size > LIMITE_BYTES) {
        throw new Error(`"${arquivo.name}" é grande demais (limite de 100 MB).`);
    }
    let blob = arquivo;
    if (ehHeic) {
        const heic2any = await carregarScript(URL_HEIC, "heic2any");
        try {
            const saida = await heic2any({ blob: arquivo, toType: "image/png" });
            blob = Array.isArray(saida) ? saida[0] : saida;
        } catch (erro) {
            throw new Error(`não consegui abrir "${arquivo.name}". O arquivo HEIC pode estar corrompido ou ser de um formato não suportado.`, { cause: erro });
        }
    }
    const ehSvg = blob.type === "image/svg+xml" || /\.svg$/i.test(arquivo.name);
    if (!ehSvg && typeof createImageBitmap === "function") {
        try {
            const bmp = await createImageBitmap(blob);
            return { fonte: bmp, largura: bmp.width, altura: bmp.height, liberar: () => bmp.close() };
        } catch { /* cai para o elemento Image */ }
    }
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.decoding = "async";
    try {
        await new Promise((ok, falha) => {
            img.onload = ok;
            img.onerror = () => falha(new Error(`não consegui abrir "${arquivo.name}". Confira se o arquivo é mesmo uma imagem desse tipo.`));
            img.src = url;
        });
    } catch (erro) {
        URL.revokeObjectURL(url);
        throw erro;
    }
    // SVG sem tamanho próprio: assume 1024 px de largura
    const largura = img.naturalWidth || 1024;
    const altura = img.naturalHeight || Math.round(largura * 0.75);
    return { fonte: img, largura, altura, liberar: () => URL.revokeObjectURL(url) };
}

function desenhar(imagem, larguraDestino, alturaDestino, fundoBranco) {
    const canvas = document.createElement("canvas");
    canvas.width = larguraDestino;
    canvas.height = alturaDestino;
    const ctx = canvas.getContext("2d");
    if (fundoBranco) {
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
    }
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(imagem.fonte, 0, 0, larguraDestino, alturaDestino);
    return canvas;
}

function canvasParaBlob(canvas, tipo, qualidade) {
    return new Promise((ok, falha) => {
        canvas.toBlob((b) => (b ? ok(b) : falha(new Error("o navegador não conseguiu gerar a imagem. Tente uma imagem menor."))), tipo, qualidade);
    });
}

/** Cria a função converter para um par origem -> destino (jpg, png ou webp). */
function conversor(destino, { heic = false } = {}) {
    return async (arquivos, opcoes) => {
        const saidas = [];
        for (const arquivo of arquivos) {
            const imagem = await abrirImagem(arquivo, heic);
            try {
                let { largura, altura } = imagem;
                const maxima = Number(opcoes.largura) || 0;
                if (maxima && largura > maxima) {
                    altura = Math.max(1, Math.round(altura * (maxima / largura)));
                    largura = maxima;
                }
                const canvas = desenhar(imagem, largura, altura, destino === "jpg");
                const qualidade = destino === "png" ? undefined : Number(opcoes.qualidade) || 0.9;
                const blob = await canvasParaBlob(canvas, MIME[destino], qualidade);
                if (blob.type !== MIME[destino]) {
                    throw new Error(`este navegador não sabe gerar ${destino.toUpperCase()}. Tente outro navegador.`);
                }
                saidas.push({ nome: nomeSaida(arquivo.name, destino), blob });
            } finally {
                imagem.liberar();
            }
        }
        return saidas;
    };
}

function criar(id, de, para, aceita, descricao, termos, destino, extras = {}) {
    const opcoes = [];
    if (destino !== "png") opcoes.push(opcaoQualidade);
    opcoes.push(opcaoTamanho);
    return {
        id, categoria: "imagens", de, para, aceita, descricao, termos,
        multiplos: true, juntar: false, opcoes,
        converter: conversor(destino, extras)
    };
}

/** Monta um .ico com imagens PNG embutidas (ICONDIR + ICONDIRENTRY). */
async function montarIco(partes) {
    const buffers = await Promise.all(partes.map(async (p) => new Uint8Array(await p.blob.arrayBuffer())));
    const cabecalho = 6 + 16 * partes.length;
    const total = cabecalho + buffers.reduce((s, b) => s + b.length, 0);
    const saida = new Uint8Array(total);
    const vista = new DataView(saida.buffer);
    vista.setUint16(0, 0, true);               // reservado
    vista.setUint16(2, 1, true);               // tipo 1 = ícone
    vista.setUint16(4, partes.length, true);   // quantidade de imagens
    let deslocamento = cabecalho;
    partes.forEach((p, i) => {
        const base = 6 + 16 * i;
        vista.setUint8(base, p.tamanho >= 256 ? 0 : p.tamanho);      // largura (0 = 256)
        vista.setUint8(base + 1, p.tamanho >= 256 ? 0 : p.tamanho);  // altura
        vista.setUint8(base + 2, 0);            // cores na paleta
        vista.setUint8(base + 3, 0);            // reservado
        vista.setUint16(base + 4, 1, true);     // planos
        vista.setUint16(base + 6, 32, true);    // bits por pixel
        vista.setUint32(base + 8, buffers[i].length, true);
        vista.setUint32(base + 12, deslocamento, true);
        saida.set(buffers[i], deslocamento);
        deslocamento += buffers[i].length;
    });
    return new Blob([saida], { type: "image/x-icon" });
}

async function pngParaIco(arquivos) {
    const saidas = [];
    for (const arquivo of arquivos) {
        const imagem = await abrirImagem(arquivo, false);
        try {
            const partes = [];
            for (const tamanho of [16, 32, 48, 256]) {
                // cabe a imagem inteira no quadrado, centralizada e com transparência
                const canvas = document.createElement("canvas");
                canvas.width = tamanho;
                canvas.height = tamanho;
                const ctx = canvas.getContext("2d");
                ctx.imageSmoothingQuality = "high";
                const escala = Math.min(tamanho / imagem.largura, tamanho / imagem.altura);
                const l = imagem.largura * escala;
                const a = imagem.altura * escala;
                ctx.drawImage(imagem.fonte, (tamanho - l) / 2, (tamanho - a) / 2, l, a);
                partes.push({ tamanho, blob: await canvasParaBlob(canvas, "image/png") });
            }
            saidas.push({ nome: nomeSaida(arquivo.name, "ico"), blob: await montarIco(partes) });
        } finally {
            imagem.liberar();
        }
    }
    return saidas;
}

export const conversoes = [
    criar("png-jpg", "PNG", "JPG", ".png,image/png", "Converte PNG em JPG, mais leve para enviar e publicar. Áreas transparentes ficam brancas.", "foto imagem print comprimir", "jpg"),
    criar("jpg-png", "JPG", "PNG", ".jpg,.jpeg,image/jpeg", "Converte JPG em PNG, sem perder qualidade nas próximas edições.", "foto imagem jpeg", "png"),
    criar("webp-jpg", "WEBP", "JPG", ".webp,image/webp", "Converte WEBP em JPG para abrir em qualquer programa.", "foto imagem site", "jpg"),
    criar("webp-png", "WEBP", "PNG", ".webp,image/webp", "Converte WEBP em PNG, mantendo a transparência.", "foto imagem site", "png"),
    criar("png-webp", "PNG", "WEBP", ".png,image/png", "Converte PNG em WEBP, bem menor, ideal para sites.", "foto imagem comprimir site", "webp"),
    criar("jpg-webp", "JPG", "WEBP", ".jpg,.jpeg,image/jpeg", "Converte JPG em WEBP, com arquivo menor para sites.", "foto imagem jpeg comprimir site", "webp"),
    criar("heic-jpg", "HEIC", "JPG", ".heic,.heif,image/heic,image/heif", "Converte fotos do iPhone (HEIC) em JPG, que abre em qualquer lugar.", "iphone apple foto heif", "jpg", { heic: true }),
    criar("heic-png", "HEIC", "PNG", ".heic,.heif,image/heic,image/heif", "Converte fotos do iPhone (HEIC) em PNG.", "iphone apple foto heif", "png", { heic: true }),
    criar("svg-png", "SVG", "PNG", ".svg,image/svg+xml", "Transforma um desenho vetorial SVG em imagem PNG.", "vetor logo desenho", "png"),
    criar("gif-png", "GIF", "PNG", ".gif,image/gif", "Salva o primeiro quadro de um GIF como imagem PNG.", "animação figurinha", "png"),
    criar("bmp-png", "BMP", "PNG", ".bmp,image/bmp", "Converte BMP em PNG, bem menor e com a mesma qualidade.", "bitmap imagem", "png"),
    {
        id: "png-ico", categoria: "imagens", de: "PNG", para: "ICO",
        aceita: ".png,image/png",
        descricao: "Cria um ícone .ico com os tamanhos 16, 32, 48 e 256 px, para sites e programas.",
        termos: "icone favicon logo", multiplos: true, juntar: false,
        converter: pngParaIco
    }
];
