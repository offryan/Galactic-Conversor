// Interface: catálogo com busca e filtros, e o painel que faz a conversão escolhida.
import { categorias, conversoes, categoria, textoDeBusca, normalizar } from "./catalogo.js";
import { acordarApi } from "./conversores/api.js";
import { carregarModulo, formatarBytes } from "./util.js";

const URL_JSZIP = "https://cdn.jsdelivr.net/npm/jszip@3.10.1/+esm";

const $ = (id) => document.getElementById(id);
const el = {
    total: $("total"), busca: $("busca"), filtros: $("filtros"), catalogo: $("catalogo"), vazio: $("vazio"),
    painel: $("painel"), icone: $("painel-icone"), categoria: $("painel-categoria"), titulo: $("painel-titulo"),
    descricao: $("painel-descricao"), avisoServidor: $("aviso-servidor"), soltar: $("soltar"), arquivos: $("arquivos"),
    aceita: $("aceita"), listaArquivos: $("lista-arquivos"), opcoes: $("opcoes"), converter: $("converter"),
    status: $("status"), resultados: $("resultados"), listaResultados: $("lista-resultados"), baixarTudo: $("baixar-tudo")
};

const busca = new Map(conversoes.map((c) => [c.id, textoDeBusca(c)]));
let filtroAtivo = "todas";

let atual = null;          // conversão aberta no painel
let selecionados = [];     // File[]
let saidas = [];           // [{ nome, blob, url }]
let convertendo = false;

function svg(caminhos) {
    return `<svg viewBox="0 0 24 24" aria-hidden="true">${caminhos}</svg>`;
}

function escapar(texto) {
    return String(texto).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}

// ---------- Catálogo ----------

function montarFiltros() {
    const botoes = [{ id: "todas", nome: "Todas", total: conversoes.length }]
        .concat(categorias.map((c) => ({ ...c, total: conversoes.filter((x) => x.categoria === c.id).length })));
    el.filtros.innerHTML = botoes.map((b) => `
        <button type="button" class="filtro" data-filtro="${b.id}" aria-pressed="${b.id === filtroAtivo}"
            ${b.cor ? `style="--cor:${b.cor}"` : ""}>
            ${b.icone ? svg(b.icone) : ""}${escapar(b.nome)} <span class="contagem">${b.total}</span>
        </button>`).join("");
}

function cartao(c) {
    const cat = categoria(c.categoria);
    const selos = [];
    if (c.juntar) selos.push('<span class="selo-cartao">vários em 1</span>');
    if (c.usaServidor) selos.push('<span class="selo-cartao servidor">via servidor</span>');
    return `
        <button type="button" class="cartao" data-id="${c.id}" style="--cor:${cat.cor}">
            <span class="cartao-formatos">
                <span class="formato">${escapar(c.de)}</span>
                <svg class="seta" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14m-5-5 5 5-5 5"/></svg>
                <span class="formato destino">${escapar(c.para)}</span>
            </span>
            <span class="cartao-descricao">${escapar(c.descricao)}</span>
            ${selos.length ? `<span class="cartao-selos">${selos.join("")}</span>` : ""}
        </button>`;
}

function montarCatalogo() {
    const palavras = normalizar(el.busca.value.trim()).split(/\s+/).filter(Boolean);
    const passa = (c) =>
        (filtroAtivo === "todas" || c.categoria === filtroAtivo) &&
        palavras.every((p) => busca.get(c.id).includes(p));

    let encontrados = 0;
    el.catalogo.innerHTML = categorias.map((cat) => {
        const itens = conversoes.filter((c) => c.categoria === cat.id && passa(c));
        encontrados += itens.length;
        if (itens.length === 0) return "";
        return `
            <section class="grupo" style="--cor:${cat.cor}">
                <h2 class="grupo-titulo">${svg(cat.icone)}${escapar(cat.nome)} <span class="contagem">${itens.length}</span></h2>
                <div class="grade">${itens.map(cartao).join("")}</div>
            </section>`;
    }).join("");
    el.vazio.hidden = encontrados > 0;
}

el.filtros.addEventListener("click", (evento) => {
    const botao = evento.target.closest("[data-filtro]");
    if (!botao) return;
    filtroAtivo = botao.dataset.filtro;
    el.filtros.querySelectorAll("[data-filtro]").forEach((b) => b.setAttribute("aria-pressed", b === botao));
    montarCatalogo();
});

el.busca.addEventListener("input", montarCatalogo);

el.catalogo.addEventListener("click", (evento) => {
    const botao = evento.target.closest("[data-id]");
    if (botao) location.hash = botao.dataset.id;
});

// "/" leva para a busca, como em muitos sites
document.addEventListener("keydown", (evento) => {
    if (evento.key === "/" && !el.painel.open && document.activeElement !== el.busca) {
        evento.preventDefault();
        el.busca.focus();
    }
});

// ---------- Painel ----------

function abrirPeloEndereco() {
    let id = "";
    try {
        id = decodeURIComponent(location.hash.slice(1));
    } catch {
        id = "";
    }
    const conversao = conversoes.find((c) => c.id === id);
    if (conversao) abrir(conversao);
    else if (el.painel.open && !convertendo) el.painel.close();
}

function abrir(conversao) {
    // com o painel aberto, não troca no meio da conversão; fechado, a conversão antiga é descartada
    if (convertendo && el.painel.open) return;
    atual = conversao;
    const cat = categoria(conversao.categoria);
    el.painel.style.setProperty("--cor", cat.cor);
    el.icone.innerHTML = svg(cat.icone);
    el.categoria.textContent = cat.nome;
    el.titulo.textContent = `${conversao.de} para ${conversao.para}`;
    el.descricao.textContent = conversao.descricao;
    el.avisoServidor.hidden = !conversao.usaServidor;
    el.arquivos.accept = conversao.aceita;
    el.arquivos.multiple = Boolean(conversao.multiplos || conversao.juntar);
    el.aceita.textContent = "Aceita: " + aceitaLegivel(conversao.aceita);
    document.title = `${conversao.de} para ${conversao.para} · Galactic Conversor`;

    selecionados = [];
    limparSaidas();
    montarOpcoes();
    atualizarArquivos();
    mostrarStatus("");
    if (!el.painel.open) el.painel.showModal();
    if (conversao.usaServidor) acordarApi();
}

function aceitaLegivel(aceita) {
    return aceita.split(",").map((t) => t.trim()).filter((t) => t.startsWith(".")).join(" ") || aceita;
}

el.painel.addEventListener("close", () => {
    limparSaidas();
    selecionados = [];
    atual = null;
    document.title = "Galactic Conversor";
    if (location.hash) history.replaceState(null, "", location.pathname + location.search);
});

// Impede fechar no meio da conversão (Esc também dispara "cancel")
el.painel.addEventListener("cancel", (evento) => {
    if (convertendo) evento.preventDefault();
});
el.painel.querySelector("form").addEventListener("submit", (evento) => {
    if (convertendo) evento.preventDefault();
});

// Clique fora da caixa fecha o painel
el.painel.addEventListener("click", (evento) => {
    if (evento.target === el.painel && !convertendo) el.painel.close();
});

window.addEventListener("hashchange", abrirPeloEndereco);

// ---------- Opções ----------

function montarOpcoes() {
    const opcoes = atual.opcoes || [];
    el.opcoes.innerHTML = opcoes.map((o) => {
        const id = `opcao-${o.id}`;
        if (o.tipo === "faixa") {
            return `<div class="opcao">
                <label for="${id}">${escapar(o.rotulo)} <output for="${id}">${Math.round(o.padrao * 100)}%</output></label>
                <input type="range" id="${id}" data-opcao="${o.id}" min="${o.min}" max="${o.max}" step="${o.passo}" value="${o.padrao}">
            </div>`;
        }
        if (o.tipo === "lista") {
            return `<div class="opcao">
                <label for="${id}">${escapar(o.rotulo)}</label>
                <select id="${id}" data-opcao="${o.id}">
                    ${o.itens.map((i) => `<option value="${escapar(i.valor)}" ${String(i.valor) === String(o.padrao) ? "selected" : ""}>${escapar(i.rotulo)}</option>`).join("")}
                </select>
            </div>`;
        }
        return `<div class="opcao opcao-marcar">
            <input type="checkbox" id="${id}" data-opcao="${o.id}" ${o.padrao ? "checked" : ""}>
            <label for="${id}">${escapar(o.rotulo)}</label>
        </div>`;
    }).join("");
    el.opcoes.hidden = opcoes.length === 0;
}

el.opcoes.addEventListener("input", (evento) => {
    if (evento.target.type === "range") {
        evento.target.parentElement.querySelector("output").textContent = `${Math.round(evento.target.value * 100)}%`;
    }
});

function lerOpcoes() {
    const valores = {};
    for (const o of atual.opcoes || []) {
        const campo = el.opcoes.querySelector(`[data-opcao="${o.id}"]`);
        if (o.tipo === "marcar") valores[o.id] = campo.checked;
        else if (o.tipo === "faixa" || typeof o.padrao === "number") valores[o.id] = Number(campo.value);
        else valores[o.id] = campo.value;
    }
    return valores;
}

// ---------- Arquivos ----------

function aceitaArquivo(arquivo) {
    const nome = arquivo.name.toLowerCase();
    return atual.aceita.split(",").map((t) => t.trim().toLowerCase()).some((t) =>
        t.startsWith(".") ? nome.endsWith(t) :
        t.endsWith("/*") ? arquivo.type.startsWith(t.slice(0, -1)) :
        arquivo.type === t);
}

function adicionarArquivos(lista) {
    if (!atual || convertendo) return;
    const novos = [...lista];
    const validos = novos.filter(aceitaArquivo);
    const recusados = novos.length - validos.length;
    if (validos.length > 0) {
        const varios = atual.multiplos || atual.juntar;
        selecionados = varios ? selecionados.concat(validos) : validos.slice(0, 1);
        limparSaidas();
        atualizarArquivos();
    }
    if (recusados > 0) {
        mostrarStatus(`${recusados === 1 ? "1 arquivo foi ignorado" : `${recusados} arquivos foram ignorados`}: o formato não é ${aceitaLegivel(atual.aceita)}.`, "erro");
    } else if (validos.length > 0) {
        mostrarStatus("");
    }
}

function atualizarArquivos() {
    if (!atual) return;
    el.listaArquivos.innerHTML = selecionados.map((a, i) => `
        <li>
            <span class="arquivo-nome">${escapar(a.name)}</span>
            <span class="arquivo-tamanho">${formatarBytes(a.size)}</span>
            <button type="button" class="remover" data-remover="${i}" aria-label="Remover ${escapar(a.name)}">
                ${svg('<path d="M6 6l12 12M18 6 6 18"/>')}
            </button>
        </li>`).join("");
    el.converter.disabled = selecionados.length === 0 || convertendo;
    el.converter.textContent = selecionados.length > 1 && !atual.juntar
        ? `Converter ${selecionados.length} arquivos`
        : atual.juntar && selecionados.length > 1 ? `Juntar ${selecionados.length} arquivos` : "Converter";
    const temArquivos = selecionados.length > 0;
    el.soltar.classList.toggle("compacto", temArquivos);
    el.soltar.querySelector("strong").textContent = !temArquivos ? "Arraste os arquivos aqui"
        : el.arquivos.multiple ? "Adicionar mais arquivos" : "Trocar o arquivo";
}

el.listaArquivos.addEventListener("click", (evento) => {
    const botao = evento.target.closest("[data-remover]");
    if (!botao || convertendo) return;
    selecionados.splice(Number(botao.dataset.remover), 1);
    limparSaidas();
    atualizarArquivos();
});

el.arquivos.addEventListener("change", () => {
    adicionarArquivos(el.arquivos.files);
    el.arquivos.value = "";
});

["dragenter", "dragover"].forEach((tipo) => el.soltar.addEventListener(tipo, (evento) => {
    evento.preventDefault();
    el.soltar.classList.add("arrastando");
}));
["dragleave", "drop"].forEach((tipo) => el.soltar.addEventListener(tipo, (evento) => {
    evento.preventDefault();
    el.soltar.classList.remove("arrastando");
}));
el.soltar.addEventListener("drop", (evento) => adicionarArquivos(evento.dataTransfer.files));

// Soltar o arquivo fora da área não deve abrir o arquivo no lugar do site
window.addEventListener("dragover", (evento) => evento.preventDefault());
window.addEventListener("drop", (evento) => evento.preventDefault());

// ---------- Conversão ----------

function mostrarStatus(texto, tipo = "") {
    el.status.textContent = texto;
    el.status.className = `status ${tipo}`;
}

function limparSaidas() {
    saidas.forEach((s) => URL.revokeObjectURL(s.url));
    saidas = [];
    el.listaResultados.innerHTML = "";
    el.resultados.hidden = true;
}

function baixar(url, nome) {
    const a = document.createElement("a");
    a.href = url;
    a.download = nome;
    document.body.appendChild(a);
    a.click();
    a.remove();
}

el.converter.addEventListener("click", async () => {
    if (!atual || selecionados.length === 0 || convertendo) return;
    const conversao = atual;
    const opcoes = lerOpcoes();
    const lotes = conversao.juntar ? [selecionados] : selecionados.map((a) => [a]);
    const falhas = [];

    convertendo = true;
    el.painel.classList.add("ocupado");
    atualizarArquivos();
    limparSaidas();

    for (const [i, lote] of lotes.entries()) {
        if (atual !== conversao) break;
        const prefixo = lotes.length > 1 ? `${i + 1} de ${lotes.length} · ${lote[0].name}: ` : "";
        const progresso = (texto) => {
            if (atual === conversao) mostrarStatus(prefixo + texto, "andamento");
        };
        progresso("Convertendo...");
        try {
            const resultado = await conversao.converter(lote, opcoes, progresso);
            if (atual !== conversao) break;
            for (const r of resultado) saidas.push({ ...r, url: URL.createObjectURL(r.blob) });
        } catch (erro) {
            if (atual !== conversao) break;
            console.error(erro);
            falhas.push(`${lote.length === 1 ? lote[0].name : "Arquivos"}: ${erro.message || erro}`);
        }
    }

    convertendo = false;
    el.painel.classList.remove("ocupado");
    if (atual !== conversao) {
        // o painel foi fechado ou trocado no meio: libera o botão da conversão nova, se houver
        atualizarArquivos();
        return;
    }

    atualizarArquivos();
    mostrarResultados();
    if (falhas.length === 0) {
        mostrarStatus(saidas.length === 1 ? "Conversão concluída! O download começou." : `Conversão concluída: ${saidas.length} arquivos.`, "ok");
        if (saidas.length === 1) baixar(saidas[0].url, saidas[0].nome);
    } else {
        const texto = falhas.length === 1 && lotes.length === 1 ? `Não deu certo: ${falhas[0].replace(/^[^:]+: /, "")}` : `Alguns arquivos falharam. ${falhas.join(" · ")}`;
        mostrarStatus(texto, "erro");
    }
});

function mostrarResultados() {
    if (saidas.length === 0) return;
    el.listaResultados.innerHTML = saidas.map((s, i) => `
        <li>
            <span class="arquivo-nome">${escapar(s.nome)}</span>
            <span class="arquivo-tamanho">${formatarBytes(s.blob.size)}</span>
            <a class="botao-baixar" href="${s.url}" download="${escapar(s.nome)}" data-saida="${i}">
                ${svg('<path d="M12 4v12m0 0-4-4m4 4 4-4"/><path d="M4 18v1a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-1"/>')} Baixar
            </a>
        </li>`).join("");
    el.baixarTudo.hidden = saidas.length < 2;
    el.resultados.hidden = false;
}

el.baixarTudo.addEventListener("click", async () => {
    const snapshot = saidas;
    const idConversao = atual ? atual.id : "arquivos";
    if (snapshot.length === 0) return;
    el.baixarTudo.disabled = true;
    try {
        const { default: JSZip } = await carregarModulo(URL_JSZIP);
        if (saidas !== snapshot) return;
        const zip = new JSZip();
        const usados = new Map();
        for (const s of snapshot) {
            // nomes repetidos ganham um número, para nada ser sobrescrito no zip
            const n = usados.get(s.nome) || 0;
            usados.set(s.nome, n + 1);
            zip.file(n === 0 ? s.nome : s.nome.replace(/(\.[^.]+)?$/, ` (${n + 1})$1`), s.blob);
        }
        const blob = await zip.generateAsync({ type: "blob" });
        if (saidas !== snapshot) return;
        const url = URL.createObjectURL(blob);
        baixar(url, `galactic-conversor-${idConversao}.zip`);
        setTimeout(() => URL.revokeObjectURL(url), 10000);
    } catch (erro) {
        if (saidas === snapshot) mostrarStatus(erro.message, "erro");
    } finally {
        el.baixarTudo.disabled = false;
    }
});

// ---------- Início ----------

el.total.textContent = conversoes.length;
montarFiltros();
montarCatalogo();
abrirPeloEndereco();
