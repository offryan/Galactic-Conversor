// Utilitários compartilhados pelos conversores.

const modulos = new Map();
const scripts = new Map();

/** Importa um módulo ES de uma CDN uma vez só (as bibliotecas só baixam quando alguém usa). */
export function carregarModulo(url) {
    if (!modulos.has(url)) {
        const promessa = import(/* @vite-ignore */ url).catch((erro) => {
            modulos.delete(url);
            throw new Error("não foi possível carregar uma biblioteca necessária. Verifique a internet e tente de novo.", { cause: erro });
        });
        modulos.set(url, promessa);
    }
    return modulos.get(url);
}

/** Carrega um script clássico (UMD) uma vez só e devolve a variável global que ele cria. */
export function carregarScript(url, globalCriada) {
    if (!scripts.has(url)) {
        const promessa = new Promise((resolver, rejeitar) => {
            const tag = document.createElement("script");
            tag.src = url;
            tag.async = true;
            tag.crossOrigin = "anonymous";
            tag.onload = () => resolver(globalCriada ? window[globalCriada] : undefined);
            tag.onerror = () => {
                scripts.delete(url);
                tag.remove();
                rejeitar(new Error("não foi possível carregar uma biblioteca necessária. Verifique a internet e tente de novo."));
            };
            document.head.appendChild(tag);
        });
        scripts.set(url, promessa);
    }
    return scripts.get(url);
}

/** "fotos/praia.final.png" + "jpg" -> "praia.final.jpg" */
export function nomeSaida(nomeOriginal, extensao) {
    const base = nomeOriginal.split(/[\\/]/).pop().replace(/\.[^.]+$/, "") || "arquivo";
    return `${base}.${extensao}`;
}

export function lerTexto(arquivo) {
    return arquivo.text();
}

export function blobDeTexto(texto, tipo = "text/plain") {
    return new Blob([texto], { type: `${tipo};charset=utf-8` });
}

/** Mesmo que blobDeTexto, com BOM: o Excel só reconhece acentos em CSV UTF-8 com ele. */
export function blobCsv(texto) {
    return new Blob(["﻿", texto], { type: "text/csv;charset=utf-8" });
}

export function formatarBytes(bytes) {
    if (bytes < 1024) return `${bytes} B`;
    const unidades = ["KB", "MB", "GB"];
    let valor = bytes / 1024;
    let i = 0;
    while (valor >= 1024 && i < unidades.length - 1) {
        valor /= 1024;
        i++;
    }
    return `${valor.toLocaleString("pt-BR", { maximumFractionDigits: 1 })} ${unidades[i]}`;
}
