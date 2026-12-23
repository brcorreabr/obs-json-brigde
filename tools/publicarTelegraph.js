// Publica um arquivo Markdown no Telegraph (https://telegra.ph).
// Uso: npm run telegraph:publicar -- <arquivo.md> [--publicar] [--autor "Nome"] [--imagens url1,url2,...]
//
// Sem --publicar só converte e mostra o JSON de nós (prévia, nada sai da máquina).
// O título vem do primeiro "# ". O Telegraph não tem tabela, então cada linha de tabela
// vira um item de lista ("**coluna 1:** cabeçalho valor | ..."), legível no celular sem rolagem lateral.
// Com --imagens, a N-ésima tabela vira a N-ésima imagem (URL pública; o upload do Telegraph está desativado).
// A conta anônima e o caminho de cada página ficam em data/telegraph.json (fora do git):
// publicar de novo o mesmo arquivo edita a página existente (editPage) em vez de criar outra.
import fs from 'node:fs';
import path from 'node:path';
import { mdParaNos, publicarMarkdown } from '../src/services/telegraph.js';

const args = process.argv.slice(2);
const autorIdx = args.indexOf('--autor');
const autor = autorIdx >= 0 ? args[autorIdx + 1] || '' : '';
const imgIdx = args.indexOf('--imagens');
const imagens = imgIdx >= 0 ? (args[imgIdx + 1] || '').split(',').map((u) => u.trim()).filter(Boolean) : [];
const valorDeFlag = new Set([autorIdx, imgIdx].filter((x) => x >= 0).map((x) => x + 1));
const arquivo = args.find((a, i) => !a.startsWith('--') && !valorDeFlag.has(i));
if (!arquivo) {
  console.error('Uso: npm run telegraph:publicar -- <arquivo.md> [--publicar] [--autor "Nome"]');
  process.exit(1);
}

const md = fs.readFileSync(arquivo, 'utf8');
const { titulo: tituloMd, nos } = mdParaNos(md, { imagens });
const titulo = tituloMd || path.basename(arquivo, '.md');
const tamanho = Buffer.byteLength(JSON.stringify(nos));
console.log(`Título: ${titulo}\nNós: ${nos.length} (${tamanho} bytes de 64 KB)`);

if (!args.includes('--publicar')) {
  console.log(JSON.stringify(nos, null, 2));
  console.log('\nPrévia apenas. Rode com --publicar para enviar ao Telegraph.');
  process.exit(0);
}

// Sem "# " no arquivo, o nome do arquivo vira o título (e o endereço, na criação).
const pagina = await publicarMarkdown({ chave: path.resolve(arquivo), md, tituloCaminho: tituloMd ? '' : titulo, imagens, autor });
console.log(`${pagina.criada ? 'Página criada' : 'Página atualizada'}: ${pagina.url}`);
