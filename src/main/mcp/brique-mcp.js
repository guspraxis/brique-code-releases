// MCP Brique: the MCP server every agent starts, copied in each project (.brique/mcp/). It speaks MCP over stdin/stdout
// and forwards each tool call to the app (mcp-bridge.js) on 127.0.0.1, with the port and token of pont-mcp.json.
// Nothing but Node itself. Logs go to stderr only (stdout is the MCP channel).
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const readline = require('readline');

const VERSION = '1.0.0';
const GAME_DIR = path.resolve(__dirname, '..', '..');
// The folder's name is not always the project's (« Mon Site », an opened folder, is « mon-site »).
const GAME_ID = process.env.BRIQUE_PROJET || path.basename(GAME_DIR);
const PONT = process.env.BRIQUE_PONT || path.join(process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'), 'Brique Code', 'pont-mcp.json');
// Who calls: the agent's terminal tag (BRIQUE_TAG, « claude-2 »), passed down by the agent's CLI; Brique shows its name.
const AGENT = process.env.BRIQUE_AGENT || process.env.BRIQUE_TAG || null;
const CALL_MS = 10 * 60 * 1000

const TOOLS = [
  {
    name: 'etat',
    description: 'Le projet et les IA qui y travaillent en ce moment.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'equipe',
    description: 'Travailler à plusieurs IA. "prendre" AVANT de modifier : une étape du plan ou ta demande (quoi) et les fichiers que tu vas changer (cibles). "finir" : fait et testé (quoi : une ligne utile aux autres). "rendre" : tu laisses. "dire" : 300 lettres à une autre IA, sans attendre de réponse. "avis" : la réponse d’une autre IA sur un choix difficile. "voir" : qui fait quoi. "confier" : une tâche à une aide, seulement si tu es le chef en mode orchestrateur.',
    inputSchema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['prendre', 'finir', 'rendre', 'dire', 'avis', 'voir', 'confier'] },
        quoi: { type: 'string', description: 'Numéro ou texte de l’étape, note, message ou question. Avec confier : la tâche complète.' },
        cibles: { type: 'array', items: { type: 'string' } },
        a: { type: 'string', description: 'Avec dire : « Codex #2 ». Vide : toutes.' },
        fiches: { type: 'array', items: { type: 'string' }, description: 'Avec confier, identifiants à consulter.' },
        nom: { type: 'string', description: 'Avec confier : un mot pour l’aide, « menu ». Le même : elle continue.' },
        taille: { type: 'string', enum: ['petite', 'moyenne', 'grosse', 'enorme'], description: 'Avec confier.' },
        ia: { type: 'string', enum: ['claude', 'codex', 'agy', 'gemini', 'opencode'], description: 'Avec confier, seulement si la personne veut cette IA.' },
      },
      required: ['action'],
      additionalProperties: false,
    },
  },
  {
    name: 'memoire',
    description: 'Mémoire partagée. chercher par mots ou filtre, catalogue pour les titres, lire par id avant modifier ou archiver (id et revision requis). retenir une phrase utile, regle seulement sur demande explicite.',
    inputSchema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['chercher', 'catalogue', 'reprise', 'lire', 'retenir', 'modifier', 'archiver'] },
        quoi: { type: 'string', description: 'Mots cherchés ou phrase à retenir (300 caractères).' },
        genre: { type: 'string', enum: ['info', 'decision', 'piege', 'bug', 'regle'] },
        id: { type: 'string' }, revision: { type: 'string' }, titre: { type: 'string' },
        module: { type: 'string', description: 'Ex. Interface/Navigation' },
        debut: { type: 'integer', minimum: 0 }, etiquette: { type: 'string' }, fichier: { type: 'string' },
        etiquettes: { type: 'array', items: { type: 'string' } },
        fiche: { type: 'string' }, fichiers: { type: 'array', items: { type: 'string' } },
      },
      required: ['action'],
      additionalProperties: false,
    },
  },
  {
    name: 'presenter',
    description: 'Montre une proposition à la personne et attends sa réponse. Pour tout nouvel écran, toute refonte ou tout changement de style : une maquette ici AVANT de toucher au projet. Une fenêtre s’ouvre, elle clique dedans, puis Valider, ou Refaire avec ce qu’elle veut et ses images ; avec "choisir", elle choisit un des éléments. Sans réponse, continue puis rappelle avec "suite".',
    inputSchema: {
      type: 'object',
      properties: {
        question: { type: 'string', description: 'Courte et claire.' },
        elements: {
          type: 'array',
          description: 'Ce que tu montres (8 au plus). html : une page entière qui contient tout (style, script, images en data:, rien du web), avec de vrais boutons, menus et onglets qui réagissent, et de vrais textes ; elle s’affiche sur ordinateur et sur téléphone. fichier : une page html ou une image png ou jpg du projet.',
          items: { type: 'object', properties: { titre: { type: 'string' }, html: { type: 'string' }, fichier: { type: 'string' }, detail: { type: 'string' } } },
        },
        choisir: { type: 'boolean', description: 'true : la personne choisit un des éléments (2 au moins).' },
        attendre: { type: 'number', description: 'Secondes à attendre (10 à 160, défaut 150).' },
        suite: { type: 'string', description: 'L’id d’une demande déjà faite, pour attendre sa réponse.' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'apercu',
    description: 'Tes yeux et tes mains sur le projet : lance le site ou l’appli, te montre une photo, les erreurs de la page et ce qu’on peut toucher, clique et écrit comme une personne. Sans étape : regarde. Une appli Electron se teste pareil ; un autre programme se regarde seulement. Après un changement visible, essaie-le ici avant de dire que c’est fini.',
    inputSchema: {
      type: 'object',
      properties: {
        etapes: {
          type: 'array',
          description: 'Faites dans l’ordre, 20 au plus ; ça s’arrête à la première ratée. La page reste ouverte entre deux appels.',
          items: {
            type: 'object',
            properties: {
              action: { type: 'string', enum: ['cliquer', 'ecrire', 'touche', 'aller', 'defiler', 'attendre', 'taille', 'recharger', 'relancer', 'arreter'], description: 'relancer (en premier) : redémarre le programme.' },
              quoi: { type: 'string', description: 'cliquer, ecrire : le numéro dans la liste, le texte visible ou un sélecteur CSS (cliquer aussi « x,y »). touche : Entrée, Échap, haut, a… aller : /page. defiler : bas ou haut. taille : ordinateur, tablette, telephone.' },
              texte: { type: 'string', description: 'Avec ecrire. Remplace ce qu’il y avait.' },
              duree: { type: 'number', description: 'Millisecondes, avec attendre ou touche (garder appuyé).' },
            },
            required: ['action'],
            additionalProperties: false,
          },
        },
        photo: { type: 'boolean', description: 'false : seulement le texte.' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'web',
    description: 'Un site d’Internet, lu en texte, court exprès. "page" l’ouvre ; "trouver" ne rend que les passages utiles : à préférer. Puis "etapes" pour cliquer ou écrire. Pour chercher sur Internet, prends d’abord ton propre outil de recherche. Aucun compte n’y est connecté. N’envoie, ne publie et n’achète rien sans l’accord de la personne.',
    inputSchema: {
      type: 'object',
      properties: {
        page: { type: 'string', description: 'L’adresse. Vide : la page déjà ouverte.' },
        trouver: { type: 'string', description: 'Quelques mots cherchés dans la page.' },
        suite: { type: 'integer', description: 'Lire à partir de cette lettre.' },
        etapes: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              action: { type: 'string', enum: ['cliquer', 'ecrire', 'touche', 'defiler', 'attendre', 'retour', 'recharger'] },
              quoi: { type: 'string', description: 'Le texte visible, le nom du champ ou un sélecteur CSS ; touche : Entrée.' },
              texte: { type: 'string' },
            },
            required: ['action'],
            additionalProperties: false,
          },
        },
        photo: { type: 'boolean', description: 'true : aussi une image, chère. Seulement si l’aspect compte.' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'github',
    description: 'Le compte GitHub de la personne, déjà connecté : passe par ici, pas par gh. Ce projet : "etat" ; "envoyer" crée le dépôt privé s’il manque et envoie tout, en une fois. La personne dit oui la première fois seulement. Tout le compte : "lire" et "ecrire" avec un chemin de l’API GitHub (repos, fichiers, tickets, demandes de fusion). Écris seulement si la personne vient de te le demander. Dis-lui ensuite le lien, ou l’erreur exacte.',
    inputSchema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['etat', 'envoyer', 'lire', 'ecrire'] },
        message: { type: 'string', description: 'Avec envoyer : ce qui a changé, court.' },
        chemin: { type: 'string', description: 'Exemples : user/repos?per_page=30&sort=pushed ; repos/moi/x/contents/a.js ; repos/moi/x/issues' },
        methode: { type: 'string', enum: ['POST', 'PUT', 'PATCH', 'DELETE'], description: 'Avec ecrire. PUT sur contents : crée ou remplace un fichier ; POST sur user/repos : crée un dépôt, privé sauf private:false.' },
        corps: { type: 'object', description: 'Avec ecrire : les champs de l’API, par exemple {"name":"x"} ou {"message":"…","branch":"main"}.', additionalProperties: true },
        contenu: { type: 'string', description: 'Le texte entier du fichier écrit dans contents (ni base64 ni sha à donner).' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'cles',
    description: 'Les clés API de la personne (ElevenLabs, OpenAI…). Brique les garde, tu ne les vois jamais : ne les demande pas dans la conversation, n’en écris aucune dans un fichier. Dans le code, lis la variable (process.env.ELEVENLABS_API_KEY) côté serveur, jamais dans une page web. Brique la donne au programme quand il le lance (bouton « Lancer », outil apercu), pas à ton terminal. "voir" : celles du projet. "demander" : une fenêtre s’ouvre, la personne colle la clé. "appeler" : une requête d’essai au service ; {cle} y est remplacé par la clé, ou l’en-tête habituel est mis tout seul.',
    inputSchema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['voir', 'demander', 'appeler'] },
        nom: { type: 'string', description: 'La variable : ELEVENLABS_API_KEY.' },
        service: { type: 'string', description: 'demander : le nom du service.' },
        pourquoi: { type: 'string', description: 'demander : à quoi elle sert dans ce projet, en une phrase simple.' },
        page: { type: 'string', description: 'demander : l’adresse https où la personne crée sa clé.' },
        hote: { type: 'string', description: 'demander : l’hôte de l’API, comme api.elevenlabs.io.' },
        entete: { type: 'string', description: 'demander : comment la clé s’envoie, comme « Authorization: Bearer {cle} ».' },
        methode: { type: 'string', enum: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] },
        url: { type: 'string' },
        entetes: { type: 'object', additionalProperties: { type: 'string' } },
        corps: { type: 'object', additionalProperties: true },
        fichier: { type: 'string', description: 'appeler : où ranger la réponse dans le projet (un son, une image).' },
      },
      required: ['action'],
      additionalProperties: false,
    },
  },
  {
    name: 'outils',
    description: 'Les services que la personne a branchés dans Brique : {services}. Avec "service" seul : ce qu’on peut y faire. Avec "outil" : ce qu’il attend. Avec "args" : le fait. Ce qui efface ou envoie attend son accord.',
    inputSchema: {
      type: 'object',
      properties: { service: { type: 'string' }, outil: { type: 'string' }, args: { type: 'object', additionalProperties: true } },
      required: ['service'],
      additionalProperties: false,
    },
  },
  {
    name: 'aide',
    description: 'Le mode d’emploi de Brique, pour répondre à la personne sur l’application elle-même.',
    inputSchema: { type: 'object', properties: { question: { type: 'string' } }, additionalProperties: false },
  },
];

// « outils » only when a service is connected.
function toolsNow(services) {
  return TOOLS.filter((t) => t.name !== 'outils' || services.length).map((t) => (t.name === 'outils' ? { ...t, description: t.description.replace('{services}', services.join(', ')) } : t));
}

function send(message) {
  process.stdout.write(`${JSON.stringify(message)}\n`);
}

function readPont() {
  try { return JSON.parse(fs.readFileSync(PONT, 'utf8')); } catch { return null; }
}

// Calls under way, by JSON-RPC id: one the agent cancels is hung up.
const inflight = new Map();
const cancelled = new Set();

function forward(tool, args, id = null) {
  const pont = readPont();
  if (!pont?.port || !pont?.token) return Promise.resolve({ isError: true, content: [{ type: 'text', text: 'Brique n’est pas ouvert : demande à la personne d’ouvrir Brique (les outils Brique passent par lui).' }] });
  const body = JSON.stringify({ jeu: GAME_ID, agent: AGENT, dossier: process.cwd(), args: args || {} });
  return new Promise((resolve) => {
    // agent: false: a new connection each call . A kept-alive one that Brique's server closes after
    // 5 s idle, reused at that moment, answered ECONNRESET to a call Brique never saw.
    const req = http.request({
      host: '127.0.0.1', port: pont.port, method: 'POST', path: `/outil/${tool}`, timeout: CALL_MS, agent: false,
      headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body), 'x-brique-pont': pont.token },
    }, (res) => {
      const chunks = [];
      // Brique closed mid-answer (it quits while sending a big image): an answer, never a crash of this server.
      const cut = () => resolve({ isError: true, content: [{ type: 'text', text: 'Brique ne répond pas (réponse coupée) : il est peut-être fermé.' }] });
      res.on('error', cut);
      res.on('aborted', cut);
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); } catch {
          resolve({ isError: true, content: [{ type: 'text', text: `Brique a répondu de travers (HTTP ${res.statusCode}).` }] });
        }
      });
    });
    req.on('timeout', () => req.destroy(new Error('trop long')));
    req.on('error', (err) => resolve({ isError: true, content: [{ type: 'text', text: `Brique ne répond pas (${err.code || err.message}) : il est peut-être fermé.` }] }));
    req.on('close', () => { if (inflight.get(id) === req) inflight.delete(id); });
    if (id != null) inflight.set(id, req);
    req.end(body);
  });
}

// The answer to one message, null for a notification. Also used by Brique itself (mcp-bridge.js): call(tool, args, id).
async function answer(msg, { services = [], call }) {
  const { id, method, params } = msg;
  if (id === undefined || id === null) return null;
  const result = (r) => ({ jsonrpc: '2.0', id, result: r });
  const error = (code, message) => ({ jsonrpc: '2.0', id, error: { code, message } });
  try {
    if (method === 'initialize') {
      return result({
        protocolVersion: params?.protocolVersion || '2025-06-18',
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: 'Brique', version: VERSION },
        instructions: 'Plusieurs IA travaillent dans ce projet : equipe "prendre" avant de modifier, "finir" après. memoire "chercher" et "retenir" : ce que les IA savent déjà du projet. apercu : ouvrir, regarder et tester le site ou l’appli. presenter pose une question à la personne.',
      });
    }
    if (method === 'tools/list') return result({ tools: toolsNow(services) });
    if (method === 'tools/call') return TOOLS.some((t) => t.name === params?.name) ? result(await call(params.name, params.arguments || {}, id)) : error(-32602, `Outil inconnu : ${params?.name}`);
    return method === 'ping' ? result({}) : error(-32601, `Méthode inconnue : ${method}`);
  } catch (err) { return error(-32603, err.message); }
}

async function handle(msg) {
  if (msg.method === 'notifications/cancelled') {
    const req = inflight.get(msg.params?.requestId);
    if (!req) return;
    cancelled.add(msg.params.requestId);
    inflight.delete(msg.params.requestId);
    req.destroy(new Error('annulé'));
    return;
  }
  const said = await answer(msg, { services: readPont()?.services, call: forward });
  // A cancelled call gets no answer (MCP: the client already dropped it).
  if (said && !cancelled.delete(msg.id)) send(said);
}

// Run by an agent: listens on stdin. Required by Brique's tests: only gives its tool list.
if (require.main === module) {
  const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
  rl.on('line', (line) => {
    if (!line.trim()) return;
    let msg;
    try { msg = JSON.parse(line); } catch {
      send({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'JSON illisible' } });
      return;
    }
    handle(msg);
  });
  rl.on('close', () => process.exit(0));
}

module.exports = { TOOLS, answer };
