// Conversões de áudio (e extração de áudio de vídeo), tudo no navegador.
import { carregarModulo, nomeSaida } from "../util.js";

const URL_LAME = "https://cdn.jsdelivr.net/npm/@breezystack/lamejs@1.2.7/+esm";
const LIMITE_BYTES = 200 * 1024 * 1024;

const ACEITA_AUDIO = ".mp3,.ogg,.oga,.m4a,.flac,.wav,audio/mpeg,audio/ogg,audio/mp4,audio/x-m4a,audio/flac,audio/wav,audio/x-wav";

const opcaoBitrate = {
    id: "bitrate", rotulo: "Qualidade (kbps)", tipo: "lista", padrao: "192",
    itens: [
        { valor: "128", rotulo: "128 kbps (menor arquivo)" },
        { valor: "192", rotulo: "192 kbps (equilibrado)" },
        { valor: "320", rotulo: "320 kbps (máxima)" }
    ]
};

/** Decodifica o áudio do arquivo (ou a trilha de áudio de um vídeo). */
async function decodificar(arquivo, ehVideo) {
    if (arquivo.size > LIMITE_BYTES) {
        throw new Error(`"${arquivo.name}" é grande demais (limite de 200 MB). Use um arquivo menor.`);
    }
    const Contexto = window.AudioContext || window.webkitAudioContext;
    if (!Contexto) throw new Error("este navegador não tem suporte a áudio para esta conversão. Tente o Chrome, Edge ou Firefox atualizado.");
    // 44,1 kHz fixo: o encoder de MP3 não aceita taxas altas (ex.: 96 kHz de algumas placas de som)
    let ctx;
    try {
        ctx = new Contexto({ sampleRate: 44100 });
    } catch {
        ctx = new Contexto();
    }
    try {
        const dados = await arquivo.arrayBuffer();
        const audio = await ctx.decodeAudioData(dados);
        if (!audio.length || !audio.numberOfChannels) {
            throw new Error(`não encontrei áudio em "${arquivo.name}".`);
        }
        return audio;
    } catch (erro) {
        if (erro instanceof Error && erro.message.startsWith("não encontrei")) throw erro;
        if (ehVideo) {
            throw new Error(`este navegador não conseguiu ler o áudio de "${arquivo.name}". O vídeo pode estar sem som, ser de um formato não suportado (comum em MOV) ou estar corrompido. Tente em outro navegador ou converta o vídeo para MP4.`, { cause: erro });
        }
        throw new Error(`não consegui ler "${arquivo.name}". O arquivo pode estar corrompido ou ser de um formato que este navegador não reconhece.`, { cause: erro });
    } finally {
        ctx.close?.();
    }
}

const cederVez = () => new Promise((r) => setTimeout(r));

/** WAV PCM 16 bits escrito à mão. */
async function codificarWav(audio, progresso) {
    const canais = audio.numberOfChannels;
    const taxa = audio.sampleRate;
    const quadros = audio.length;
    const bytesDados = quadros * canais * 2;
    const buffer = new ArrayBuffer(44 + bytesDados);
    const v = new DataView(buffer);
    const texto = (pos, s) => { for (let i = 0; i < s.length; i++) v.setUint8(pos + i, s.charCodeAt(i)); };
    texto(0, "RIFF");
    v.setUint32(4, 36 + bytesDados, true);
    texto(8, "WAVE");
    texto(12, "fmt ");
    v.setUint32(16, 16, true);
    v.setUint16(20, 1, true);               // PCM
    v.setUint16(22, canais, true);
    v.setUint32(24, taxa, true);
    v.setUint32(28, taxa * canais * 2, true);
    v.setUint16(32, canais * 2, true);
    v.setUint16(34, 16, true);
    texto(36, "data");
    v.setUint32(40, bytesDados, true);

    const dadosCanais = Array.from({ length: canais }, (_, c) => audio.getChannelData(c));
    const bloco = 1 << 18;
    let pos = 44;
    for (let inicio = 0; inicio < quadros; inicio += bloco) {
        const fim = Math.min(inicio + bloco, quadros);
        for (let i = inicio; i < fim; i++) {
            for (let c = 0; c < canais; c++) {
                const s = Math.max(-1, Math.min(1, dadosCanais[c][i]));
                v.setInt16(pos, s < 0 ? s * 0x8000 : s * 0x7fff, true);
                pos += 2;
            }
        }
        progresso?.(`Gerando WAV... ${Math.round((fim / quadros) * 100)}%`);
        await cederVez();
    }
    return new Blob([buffer], { type: "audio/wav" });
}

function paraInt16(f32) {
    const saida = new Int16Array(f32.length);
    for (let i = 0; i < f32.length; i++) {
        const s = Math.max(-1, Math.min(1, f32[i]));
        saida[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
    }
    return saida;
}

/** MP3 com lamejs, em blocos, cedendo a vez para não travar a página. */
async function codificarMp3(audio, kbps, progresso) {
    const lame = await carregarModulo(URL_LAME);
    const canais = Math.min(audio.numberOfChannels, 2);
    const codificador = new lame.Mp3Encoder(canais, audio.sampleRate, kbps);
    const esquerdo = paraInt16(audio.getChannelData(0));
    const direito = canais === 2 ? paraInt16(audio.getChannelData(1)) : null;
    const tamanhoBloco = 1152 * 20;
    const partes = [];
    for (let i = 0; i < esquerdo.length; i += tamanhoBloco) {
        const e = esquerdo.subarray(i, i + tamanhoBloco);
        const mp3 = direito ? codificador.encodeBuffer(e, direito.subarray(i, i + tamanhoBloco)) : codificador.encodeBuffer(e);
        if (mp3.length) partes.push(mp3);
        if ((i / tamanhoBloco) % 10 === 0) {
            progresso?.(`Gerando MP3... ${Math.round((i / esquerdo.length) * 100)}%`);
            await cederVez();
        }
    }
    const fim = codificador.flush();
    if (fim.length) partes.push(fim);
    progresso?.("Gerando MP3... 100%");
    return new Blob(partes, { type: "audio/mpeg" });
}

function conversor(destino, ehVideo) {
    return async (arquivos, opcoes, progresso) => {
        const saidas = [];
        for (const arquivo of arquivos) {
            progresso?.(`Lendo "${arquivo.name}"...`);
            const audio = await decodificar(arquivo, ehVideo);
            const blob = destino === "mp3"
                ? await codificarMp3(audio, Number(opcoes.bitrate) || 192, progresso)
                : await codificarWav(audio, progresso);
            saidas.push({ nome: nomeSaida(arquivo.name, destino), blob });
        }
        return saidas;
    };
}

function criar(id, de, para, aceita, descricao, termos, destino, ehVideo) {
    return {
        id, categoria: "audio-video", de, para, aceita, descricao, termos,
        multiplos: true, juntar: false,
        opcoes: destino === "mp3" ? [opcaoBitrate] : undefined,
        converter: conversor(destino, ehVideo)
    };
}

const porFormato = (rotulo, aceita, termos) => [
    criar(`${rotulo.toLowerCase()}-wav`, rotulo, "WAV", aceita, `Converte ${rotulo} em WAV, sem compressão e com qualidade máxima.`, termos, "wav", false),
    criar(`${rotulo.toLowerCase()}-mp3`, rotulo, "MP3", aceita, `Converte ${rotulo} em MP3, que toca em qualquer aparelho.`, termos, "mp3", false)
];

export const conversoes = [
    ...porFormato("MP3", ".mp3,audio/mpeg", "musica som audio").slice(0, 1),
    ...porFormato("OGG", ".ogg,.oga,audio/ogg", "musica som audio"),
    ...porFormato("M4A", ".m4a,audio/mp4,audio/x-m4a", "musica som audio iphone apple aac"),
    ...porFormato("FLAC", ".flac,audio/flac", "musica som audio sem perdas"),
    criar("audio-mp3", "Áudio", "MP3", ACEITA_AUDIO, "Converte qualquer áudio (WAV, OGG, M4A, FLAC) em MP3.", "musica som audio wav", "mp3", false),
    criar("wav-mp3", "WAV", "MP3", ".wav,audio/wav,audio/x-wav", "Converte WAV em MP3, com arquivo bem menor.", "musica som audio comprimir", "mp3", false),
    criar("mp4-mp3", "MP4", "MP3", ".mp4,video/mp4", "Extrai o áudio de um vídeo MP4 e salva em MP3.", "video extrair audio musica", "mp3", true),
    criar("webm-mp3", "WEBM", "MP3", ".webm,video/webm", "Extrai o áudio de um vídeo WEBM e salva em MP3.", "video extrair audio", "mp3", true),
    criar("mov-mp3", "MOV", "MP3", ".mov,video/quicktime", "Extrai o áudio de um vídeo MOV e salva em MP3.", "video iphone extrair audio", "mp3", true),
    criar("mp4-wav", "MP4", "WAV", ".mp4,video/mp4", "Extrai o áudio de um vídeo MP4 e salva em WAV.", "video extrair audio", "wav", true),
    criar("webm-wav", "WEBM", "WAV", ".webm,video/webm", "Extrai o áudio de um vídeo WEBM e salva em WAV.", "video extrair audio", "wav", true),
    criar("mov-wav", "MOV", "WAV", ".mov,video/quicktime", "Extrai o áudio de um vídeo MOV e salva em WAV.", "video iphone extrair audio", "wav", true)
];
