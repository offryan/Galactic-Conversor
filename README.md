# Galactic Conversor

Acervo de conversões de arquivos que roda **direto no navegador**: imagens, PDFs, documentos, planilhas, áudio, vídeo, contatos, e-mails e agendas. Grátis, sem cadastro e, na maioria das conversões, sem enviar o arquivo para nenhum servidor.

🔗 **Testar agora:** https://conversor-pi-gilt.vercel.app

![Galactic Conversor](docs/preview.png)

## ✨ O que converte

| Categoria | Conversões |
|---|---|
| 🖼️ Imagens | PNG ⇄ JPG, WEBP → JPG/PNG, PNG/JPG → WEBP, HEIC (iPhone) → JPG/PNG, SVG/GIF/BMP → PNG, PNG → ICO |
| 📄 Documentos | Imagens → PDF (várias em um só), PDF → JPG/PNG/TXT, TXT → PDF, DOCX (Word) → HTML/TXT, Markdown ⇄ HTML |
| 📊 Planilhas e dados | CSV ⇄ JSON, CSV/JSON ⇄ XLSX (Excel), JSON ⇄ YAML, XML ⇄ JSON, TSV → CSV, CSV para o Excel em português |
| 🎵 Áudio e vídeo | MP3/OGG/M4A/FLAC/WAV → WAV ou MP3, vídeo MP4/WEBM/MOV → MP3 ou WAV |
| 👤 Contatos | VCF (vCard) → CSV/XLSX/JSON, CSV/XLSX → VCF |
| ✉️ E-mail e agenda | MBOX (e-mails) e ICS (agendas) → CSV, XLSX ou JSON |

Várias conversões aceitam vários arquivos de uma vez; o resultado pode ser baixado um a um ou num `.zip`. Cada conversão tem um link direto (ex.: `#png-jpg`).

## 🛠️ Como funciona

- **Front-end (este repositório):** HTML, CSS e JavaScript em módulos ES, sem etapa de build, hospedado na Vercel. Cada categoria é um módulo em `script/conversores/`, e as bibliotecas (SheetJS, pdf.js, jsPDF, mammoth, marked, turndown, lamejs, heic2any, Papa Parse, js-yaml, fast-xml-parser, JSZip) só são baixadas da CDN quando a conversão é usada.
- **Back-end:** e-mails (MBOX) e agendas (ICS) são lidos pela [ConversorAPI](https://github.com/offryan/ConversorAPI), em Python com FastAPI, hospedada no Render. O resultado vira CSV, XLSX ou JSON no navegador.

```
Navegador ──(arquivo)──▶ conversor da categoria (no próprio navegador) ──▶ download
             └─ MBOX/ICS ──▶ ConversorAPI /convert ──▶ dados ──▶ CSV / XLSX / JSON
```

Para incluir uma conversão nova, basta acrescentar um objeto ao array `conversoes` do módulo da categoria (veja os exemplos em `script/conversores/dados.js`); ela aparece sozinha no catálogo e na busca.

## ▶️ Rodando localmente

```bash
git clone https://github.com/offryan/Galactic-Conversor.git
cd Galactic-Conversor
python -m http.server 8000
```

Acesse `http://localhost:8000`. Os módulos ES precisam de um servidor (abrir o `index.html` direto do disco não funciona). Por padrão o front usa a API publicada; para usar uma API local, troque `API_BASE` em `script/conversores/api.js`.

## 📄 Licença

© 2025-2026 Ryan G. Santos. Todos os direitos reservados. O código está público apenas para portfólio e avaliação: não é permitido copiar, modificar, distribuir ou usar comercialmente sem autorização por escrito. Veja o arquivo [LICENSE](LICENSE).
