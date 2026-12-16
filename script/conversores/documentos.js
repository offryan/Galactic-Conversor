// Conversões de documentos: PDF, texto, Word, Markdown e HTML, tudo no navegador.
import { carregarModulo, carregarScript, nomeSaida, blobDeTexto, lerTexto } from "../util.js";

const URL_JSPDF = "https://cdn.jsdelivr.net/npm/jspdf@2.5.2/+esm";
const URL_PDFJS = "https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.min.mjs";
const URL_PDFJS_WORKER = "https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.worker.min.mjs";
const URL_MAMMOTH = "https://cdn.jsdelivr.net/npm/mammoth@1.8.0/mammoth.browser.min.js";
const URL_MARKED = "https://cdn.jsdelivr.net/npm/marked@12.0.2/+esm";
const URL_TURNDOWN = "https://cdn.jsdelivr.net/npm/turndown@7.2.0/+esm";

const LIMITE_BYTES = 100 * 1024 * 1024;

function conferirTamanho(arquivo) {
    if (arquivo.size > LIMITE_BYTES) {
        throw new Error(`"${arquivo.name}" é grande demais (limite de 100 MB).`);
    }
}

function escaparHtml(texto) {
    return texto.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
}

/** Monta um documento HTML completo e legível. */
function paginaHtml(titulo, corpo) {
    return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escaparHtml(titulo)}</title>
<style>
  body { font-family: system-ui, -apple-system, "Segoe UI", sans-serif; line-height: 1.6; max-width: 46rem; margin: 2rem auto; padding: 0 1rem; color: #222; }
  h1, h2, h3, h4 { line-height: 1.25; margin-top: 1.6em; }
  img { max-width: 100%; height: auto; }
  pre { background: #f4f4f4; padding: 1rem; overflow: auto; border-radius: 6px; }
  code { background: #f4f4f4; padding: 0.1em 0.3em; border-radius: 4px; }
  pre code { padding: 0; background: none; }
  blockquote { margin-left: 0; padding-left: 1rem; border-left: 4px solid #ccc; color: #555; }
  table { border-collapse: collapse; }
  th, td { border: 1px solid #ccc; padding: 0.4rem 0.7rem; }
</style>
</head>
<body>
${corpo}
</body>
</html>
`;
}

/** Desenha uma imagem em canvas (fundo branco) e devolve { dados, largura, altura } em JPEG. */
async function imagemParaJpeg(arquivo) {
    conferirTamanho(arquivo);
    const url = URL.createObjectURL(arquivo);
    try {
        const img = new Image();
        await new Promise((ok, falha) => {
            img.onload = ok;
            img.onerror = () => falha(new Error(`não consegui abrir "${arquivo.name}". Confira se é uma imagem JPG, PNG ou WEBP.`));
            img.src = url;
        });
        const canvas = document.createElement("canvas");
        canvas.width = img.naturalWidth;
        canvas.height = img.naturalHeight;
        const ctx = canvas.getContext("2d");
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0);
        return { dados: canvas.toDataURL("image/jpeg", 0.92), largura: canvas.width, altura: canvas.height };
    } finally {
        URL.revokeObjectURL(url);
    }
}

async function imagensParaPdf(arquivos, opcoes, progresso) {
    const { jsPDF } = await carregarModulo(URL_JSPDF);
    const margem = opcoes.margem ? 10 : 0;
    let pdf = null;
    for (let i = 0; i < arquivos.length; i++) {
        progresso?.(`Página ${i + 1} de ${arquivos.length}...`);
        const img = await imagemParaJpeg(arquivos[i]);
        const orientacao = img.largura > img.altura ? "landscape" : "portrait";
        if (!pdf) pdf = new jsPDF({ orientation: orientacao, unit: "mm", format: "a4" });
        else pdf.addPage("a4", orientacao);
        const larguraPagina = pdf.internal.pageSize.getWidth() - margem * 2;
        const alturaPagina = pdf.internal.pageSize.getHeight() - margem * 2;
        const escala = Math.min(larguraPagina / img.largura, alturaPagina / img.altura);
        const l = img.largura * escala;
        const a = img.altura * escala;
        pdf.addImage(img.dados, "JPEG", (pdf.internal.pageSize.getWidth() - l) / 2, (pdf.internal.pageSize.getHeight() - a) / 2, l, a);
        await new Promise((r) => setTimeout(r));
    }
    return [{ nome: nomeSaida(arquivos[0].name, "pdf"), blob: pdf.output("blob") }];
}

async function abrirPdf(arquivo) {
    conferirTamanho(arquivo);
    const pdfjs = await carregarModulo(URL_PDFJS);
    pdfjs.GlobalWorkerOptions.workerSrc = URL_PDFJS_WORKER;
    const dados = new Uint8Array(await arquivo.arrayBuffer());
    try {
        return await pdfjs.getDocument({ data: dados }).promise;
    } catch (erro) {
        if (erro?.name === "PasswordException") {
            throw new Error(`"${arquivo.name}" tem senha. Remova a senha e tente de novo.`, { cause: erro });
        }
        throw new Error(`não consegui abrir "${arquivo.name}". O arquivo pode estar corrompido ou não ser um PDF.`, { cause: erro });
    }
}

function pdfParaImagens(formato) {
    const tipo = formato === "jpg" ? "image/jpeg" : "image/png";
    return async (arquivos, opcoes, progresso) => {
        const escala = Number(opcoes.escala) || 2;
        const saidas = [];
        for (const arquivo of arquivos) {
            const pdf = await abrirPdf(arquivo);
            try {
                const base = nomeSaida(arquivo.name, "").slice(0, -1);
                const digitos = String(pdf.numPages).length;
                for (let n = 1; n <= pdf.numPages; n++) {
                    progresso?.(`Página ${n} de ${pdf.numPages}...`);
                    const pagina = await pdf.getPage(n);
                    const viewport = pagina.getViewport({ scale: escala });
                    const canvas = document.createElement("canvas");
                    canvas.width = Math.ceil(viewport.width);
                    canvas.height = Math.ceil(viewport.height);
                    const ctx = canvas.getContext("2d");
                    ctx.fillStyle = "#ffffff";
                    ctx.fillRect(0, 0, canvas.width, canvas.height);
                    await pagina.render({ canvasContext: ctx, viewport }).promise;
                    pagina.cleanup();
                    const blob = await new Promise((ok, falha) => {
                        canvas.toBlob((b) => (b ? ok(b) : falha(new Error("não consegui gerar a imagem de uma página. Tente uma resolução menor."))), tipo, 0.92);
                    });
                    const sufixo = pdf.numPages > 1 ? `-${String(n).padStart(digitos, "0")}` : "";
                    saidas.push({ nome: `${base}${sufixo}.${formato}`, blob });
                    canvas.width = canvas.height = 0;
                }
            } finally {
                pdf.destroy();
            }
        }
        return saidas;
    };
}

async function pdfParaTxt(arquivos, opcoes, progresso) {
    const saidas = [];
    for (const arquivo of arquivos) {
        const pdf = await abrirPdf(arquivo);
        try {
            const partes = [];
            for (let n = 1; n <= pdf.numPages; n++) {
                progresso?.(`Lendo página ${n} de ${pdf.numPages}...`);
                const pagina = await pdf.getPage(n);
                const conteudo = await pagina.getTextContent();
                let texto = "";
                for (const item of conteudo.items) {
                    texto += item.str;
                    texto += item.hasEOL ? "\n" : "";
                }
                pagina.cleanup();
                partes.push(`--- Página ${n} ---\n${texto.trim()}`);
            }
            const tudo = partes.join("\n\n");
            if (!tudo.replace(/--- Página \d+ ---/g, "").trim()) {
                throw new Error(`não encontrei texto em "${arquivo.name}". Ele pode ser um PDF escaneado (só imagem).`);
            }
            saidas.push({ nome: nomeSaida(arquivo.name, "txt"), blob: blobDeTexto(tudo) });
        } finally {
            pdf.destroy();
        }
    }
    return saidas;
}

async function txtParaPdf(arquivos) {
    const { jsPDF } = await carregarModulo(URL_JSPDF);
    const saidas = [];
    for (const arquivo of arquivos) {
        conferirTamanho(arquivo);
        const texto = (await lerTexto(arquivo)).replace(/\r\n?/g, "\n").replace(/\t/g, "    ");
        const pdf = new jsPDF({ unit: "mm", format: "a4" });
        const margem = 20;
        const tamanhoFonte = 11;
        const altura = tamanhoFonte * 0.3528 * 1.35;
        const largura = pdf.internal.pageSize.getWidth() - margem * 2;
        const limiteY = pdf.internal.pageSize.getHeight() - margem;
        pdf.setFont("helvetica", "normal");
        pdf.setFontSize(tamanhoFonte);
        let y = margem;
        for (const paragrafo of texto.split("\n")) {
            const linhas = paragrafo === "" ? [""] : pdf.splitTextToSize(paragrafo, largura);
            for (const linha of linhas) {
                if (y > limiteY) {
                    pdf.addPage();
                    y = margem;
                }
                pdf.text(linha, margem, y);
                y += altura;
            }
        }
        saidas.push({ nome: nomeSaida(arquivo.name, "pdf"), blob: pdf.output("blob") });
    }
    return saidas;
}

async function lerDocx(arquivo) {
    conferirTamanho(arquivo);
    return { mammoth: await carregarScript(URL_MAMMOTH, "mammoth"), buffer: await arquivo.arrayBuffer() };
}

async function docxParaHtml(arquivos) {
    const saidas = [];
    for (const arquivo of arquivos) {
        const { mammoth, buffer } = await lerDocx(arquivo);
        try {
            const resultado = await mammoth.convertToHtml({ arrayBuffer: buffer });
            const titulo = nomeSaida(arquivo.name, "").slice(0, -1);
            saidas.push({ nome: nomeSaida(arquivo.name, "html"), blob: blobDeTexto(paginaHtml(titulo, resultado.value), "text/html") });
        } catch (erro) {
            throw new Error(`não consegui ler "${arquivo.name}". Ele precisa ser um arquivo .docx (não .doc antigo).`, { cause: erro });
        }
    }
    return saidas;
}

async function docxParaTxt(arquivos) {
    const saidas = [];
    for (const arquivo of arquivos) {
        const { mammoth, buffer } = await lerDocx(arquivo);
        try {
            const resultado = await mammoth.extractRawText({ arrayBuffer: buffer });
            saidas.push({ nome: nomeSaida(arquivo.name, "txt"), blob: blobDeTexto(resultado.value) });
        } catch (erro) {
            throw new Error(`não consegui ler "${arquivo.name}". Ele precisa ser um arquivo .docx (não .doc antigo).`, { cause: erro });
        }
    }
    return saidas;
}

async function markdownParaHtml(arquivos) {
    const { marked } = await carregarModulo(URL_MARKED);
    const saidas = [];
    for (const arquivo of arquivos) {
        conferirTamanho(arquivo);
        const corpo = marked.parse(await lerTexto(arquivo));
        const titulo = nomeSaida(arquivo.name, "").slice(0, -1);
        saidas.push({ nome: nomeSaida(arquivo.name, "html"), blob: blobDeTexto(paginaHtml(titulo, corpo), "text/html") });
    }
    return saidas;
}

async function htmlParaMarkdown(arquivos) {
    const { default: TurndownService } = await carregarModulo(URL_TURNDOWN);
    const servico = new TurndownService({ headingStyle: "atx", codeBlockStyle: "fenced", bulletListMarker: "-" });
    servico.remove(["script", "style", "head"]);
    const saidas = [];
    for (const arquivo of arquivos) {
        conferirTamanho(arquivo);
        const html = await lerTexto(arquivo);
        const doc = new DOMParser().parseFromString(html, "text/html");
        const md = servico.turndown(doc.body ? doc.body.innerHTML : html);
        saidas.push({ nome: nomeSaida(arquivo.name, "md"), blob: blobDeTexto(md, "text/markdown") });
    }
    return saidas;
}

const opcaoEscala = {
    id: "escala", rotulo: "Resolução", tipo: "lista", padrao: "2",
    itens: [
        { valor: "1", rotulo: "Normal (72 dpi)" },
        { valor: "2", rotulo: "Alta (144 dpi)" },
        { valor: "3", rotulo: "Muito alta (216 dpi)" }
    ]
};

export const conversoes = [
    {
        id: "imagens-pdf", categoria: "documentos", de: "Imagens", para: "PDF",
        aceita: ".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp",
        descricao: "Junta várias imagens em um único PDF, uma por página, na ordem escolhida.",
        termos: "jpg png webp foto juntar scanner",
        multiplos: true, juntar: true,
        opcoes: [{ id: "margem", rotulo: "Deixar margem na página", tipo: "marcar", padrao: true }],
        converter: imagensParaPdf
    },
    {
        id: "pdf-jpg", categoria: "documentos", de: "PDF", para: "JPG",
        aceita: ".pdf,application/pdf",
        descricao: "Transforma cada página do PDF em uma imagem JPG.",
        termos: "paginas imagem foto", multiplos: true, juntar: false,
        opcoes: [opcaoEscala],
        converter: pdfParaImagens("jpg")
    },
    {
        id: "pdf-png", categoria: "documentos", de: "PDF", para: "PNG",
        aceita: ".pdf,application/pdf",
        descricao: "Transforma cada página do PDF em uma imagem PNG.",
        termos: "paginas imagem", multiplos: true, juntar: false,
        opcoes: [opcaoEscala],
        converter: pdfParaImagens("png")
    },
    {
        id: "pdf-txt", categoria: "documentos", de: "PDF", para: "TXT",
        aceita: ".pdf,application/pdf",
        descricao: "Extrai o texto do PDF, página por página. Não funciona em PDF escaneado (só imagem).",
        termos: "texto extrair copiar", multiplos: true, juntar: false,
        converter: pdfParaTxt
    },
    {
        id: "txt-pdf", categoria: "documentos", de: "TXT", para: "PDF",
        aceita: ".txt,text/plain",
        descricao: "Transforma um arquivo de texto em PDF, com quebra de linha e páginas automáticas.",
        termos: "texto bloco de notas", multiplos: true, juntar: false,
        converter: txtParaPdf
    },
    {
        id: "docx-html", categoria: "documentos", de: "DOCX", para: "HTML",
        aceita: ".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        descricao: "Converte um documento do Word em uma página HTML.",
        termos: "word documento site", multiplos: true, juntar: false,
        converter: docxParaHtml
    },
    {
        id: "docx-txt", categoria: "documentos", de: "DOCX", para: "TXT",
        aceita: ".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        descricao: "Tira só o texto de um documento do Word.",
        termos: "word documento texto", multiplos: true, juntar: false,
        converter: docxParaTxt
    },
    {
        id: "md-html", categoria: "documentos", de: "Markdown", para: "HTML",
        aceita: ".md,.markdown,text/markdown",
        descricao: "Transforma um arquivo Markdown em uma página HTML pronta para abrir no navegador.",
        termos: "md readme", multiplos: true, juntar: false,
        converter: markdownParaHtml
    },
    {
        id: "html-md", categoria: "documentos", de: "HTML", para: "Markdown",
        aceita: ".html,.htm,text/html",
        descricao: "Transforma uma página HTML em texto Markdown.",
        termos: "md site pagina", multiplos: true, juntar: false,
        converter: htmlParaMarkdown
    }
];
